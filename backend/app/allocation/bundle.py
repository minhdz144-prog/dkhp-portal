"""GÓI LỚP TỐT NHẤT cho 1 sinh viên tại lượt của mình (claude-02 mục 4).

Hàm thuần, CHÍNH XÁC (trừ khi chạm giới hạn nút). Sở thích của SV (≻ₛ) trên các gói lớp, theo thứ tự:
  1. vector có/không theo thứ tự nguyện vọng, so theo TỪ ĐIỂN
     (nhận HP ưu tiên 1 quan trọng hơn mọi HP phía sau cộng lại);
  2. điểm phạt TKB thấp hơn (`penalty_of` — sở thích lịch của T5.04);
  còn lại SV bàng quan → PHÁ HÒA CÔNG BỐ, so THEO THỨ TỰ ƯU TIÊN (HP 1 trước, rồi HP 2…):
  3. lớp còn NHIỀU chỗ TẠI LƯỢT hơn (để lớp khan hiếm cho người sau — Aziz, Brandt & Brill 2013);
  4. mã lớp nhỏ hơn, rồi id.
  (Khác bản thiết kế "tổng chỗ còn": phá hòa bằng TỔNG làm nhánh-và-cận không cắt được các nhánh hòa phạt — bài xấu
  nhất 304 SV chạy 46 s, 50 SV bị cắt tìm kiếm; so theo thứ tự ưu tiên thì so TIỀN TỐ được → 5,5 s, 0 bị cắt.)

Thuật toán (2 bước, cả 2 chính xác — so với oracle vét cạn ở tests/allocation, T2):
  A. Chọn TẬP học phần THAM LAM theo thứ tự ưu tiên: thêm HP c nếu S ∪ {c} còn xếp được (mỗi HP 1 lớp
     chấp nhận còn chỗ, không trùng lịch — luật 3, không trùng lớp đã đăng ký, tổng tín chỉ ≤ tối đa — luật 4).
     Tập xếp được ĐÓNG khi bỏ bớt (bỏ 1 HP khỏi phương án xếp được thì vẫn xếp được) ⇒ tham lam cho đúng cực đại
     theo từ điển của vector (tiêu chí 1). "Còn xếp được" = bài thỏa mãn ràng buộc: thử nối phương án đang có
     trước, không được mới quay lui + MRV + forward checking.
  B. Chọn lớp cho S: nhánh-và-cận theo THỨ TỰ NGUYỆN VỌNG (`_Search`): khóa (phạt, hạng lớp HP 1, hạng HP 2…),
     thử lớp "rẻ" trước, cắt nhánh khi cận dưới của phạt lớn hơn — bằng thì so tiền tố hạng.
     Cận dưới của phạt: tiết sớm/buổi tối/ngày học/ngày trống của phần đã xếp + phần BẮT BUỘC phải thêm
     + giờ trống CHẮC CHẮN còn (lỗ mà các HP còn lại không phủ hết — giờ trống có thể GIẢM khi thêm buổi).

Lý do không nhận (thứ tự công bố): lọc tĩnh CLASS_NOT_AVAILABLE → DUPLICATE_COURSE → PREREQUISITE_NOT_MET;
tại lượt CLASS_FULL → CREDIT_LIMIT_EXCEEDED → SCHEDULE_CONFLICT (nêu HP ưu tiên cao hơn LUÔN trùng nếu có);
SEARCH_LIMIT = hết giới hạn nút.
"""

from collections.abc import Callable, Mapping, Sequence
from itertools import pairwise

from app.allocation.timetable_score import (
    W_DAY,
    W_EARLY,
    W_EVENING,
    W_FREE_DAY_VIOLATED,
    W_GAP,
    is_early,
    is_evening,
    penalty_of,
)
from app.allocation.types import (
    BundleResult,
    Market,
    OfferedCourse,
    OfferedSection,
    Participant,
    Pick,
    Prefs,
    SectionRef,
    SectionsResult,
    Unassigned,
)
from app.rules.prerequisites import check_prerequisites
from app.rules.schedule_conflict import slots_conflict
from app.rules.types import Slot

DEFAULT_NODE_LIMIT = 50_000
"""Giới hạn nút / SV ở lần phân bổ chính thức (đếm `truncated` + báo cáo; đo đầu vào xấu nhất: TASKS T12.01)."""
PREVIEW_NODE_LIMIT = 20_000
"""Xem trước "nếu bạn bốc thăm lượt đầu" lúc SV lưu nguyện vọng (kèm hạn giờ 300 ms — P2)."""
TIE_NODE_LIMIT = 2_000
"""Tìm "có phương án khác cùng mức phạt không" (thống kê SV có hòa) — không ảnh hưởng kết quả."""
STOP_EVERY = 256

type ConflictCache = dict[tuple[str, str], bool]
type _SlotKey = tuple[int, int, tuple[int, ...]]
"""Khóa sắp 1 buổi TRONG 1 ngày: (tiết bắt đầu, tiết kết thúc, tuần) — đúng thứ tự của `penalty_of`."""


def build_market(courses: Sequence[OfferedCourse], sections: Sequence[OfferedSection], max_credits: int) -> Market:
    open_by_course: dict[str, list[OfferedSection]] = {}
    for s in sorted(sections, key=lambda s: (s["code"], s["id"])):
        if s["status"] == "open":
            open_by_course.setdefault(s["courseId"], []).append(s)
    return {"courses": {c["id"]: c for c in courses}, "open": open_by_course, "maxCredits": max_credits}


class _Budget:
    """Đếm nút đã duyệt; hết giới hạn (nút hoặc `should_stop` — kiểm ở nút đầu rồi mỗi 256 nút) → `truncated`."""

    __slots__ = ("limit", "should_stop", "truncated", "used")

    def __init__(self, limit: int, should_stop: Callable[[], bool] | None) -> None:
        self.limit = limit
        self.should_stop = should_stop
        self.used = 0
        self.truncated = False

    def tick(self) -> bool:
        if self.truncated:
            return False
        if self.used >= self.limit:
            self.truncated = True
            return False
        self.used += 1
        if self.should_stop is not None and self.used % STOP_EVERY == 1 and self.should_stop():
            self.truncated = True
            return False
        return True


class _Sec:
    """1 lớp trong miền giá trị — số liệu tính sẵn theo sở thích của SV đang xét."""

    __slots__ = (
        "code",
        "cost",
        "day_counts",
        "days",
        "early",
        "evening",
        "free",
        "id",
        "keys_by_day",
        "rank",
        "seats",
        "slot_masks",
        "slots",
    )

    def __init__(self, section: SectionRef, seats: int, prefs: Prefs) -> None:
        self.id = section["id"]
        self.code = section["code"]
        self.slots: list[Slot] = section["schedule"]
        self.seats = seats
        self.rank = 0  # vị trí trong miền của học phần (đặt bởi `_Search`)
        counts: dict[int, int] = {}
        keys: dict[int, list[_SlotKey]] = {}
        masks: dict[int, list[tuple[int, int]]] = {}
        for s in self.slots:
            day = s["dayOfWeek"]
            counts[day] = counts.get(day, 0) + 1
            keys.setdefault(day, []).append((s["startPeriod"], s["endPeriod"], tuple(s["weeks"])))
            masks.setdefault(day, []).append((s["startPeriod"], _period_mask(s["startPeriod"], s["endPeriod"])))
        self.day_counts = tuple(sorted(counts.items()))
        self.days = tuple(sorted(counts))
        self.keys_by_day = {day: tuple(sorted(k)) for day, k in keys.items()}
        # theo thứ: (tiết bắt đầu, bitmask các tiết của buổi) — cận dưới giờ trống (`_Search._stuck_gaps`)
        self.slot_masks = {day: tuple(sorted(m)) for day, m in masks.items()}
        self.early = sum(1 for s in self.slots if is_early(s))
        self.evening = sum(1 for s in self.slots if is_evening(s))
        self.cost = (W_EARLY * self.early if prefs["avoidEarly"] else 0) + (
            W_EVENING * self.evening if prefs["avoidEvening"] else 0
        )
        free_day = prefs["freeDay"]
        self.free = free_day is not None and free_day in counts


class _Conflicts:
    """Trùng lịch giữa 2 lớp (luật 3 — `slots_conflict`), nhớ kết quả theo cặp id (dùng chung cả lần phân bổ)."""

    __slots__ = ("cache",)

    def __init__(self, cache: ConflictCache | None) -> None:
        self.cache: ConflictCache = {} if cache is None else cache

    def __call__(self, a: _Sec, b: _Sec) -> bool:
        key = (a.id, b.id) if a.id <= b.id else (b.id, a.id)
        hit = self.cache.get(key)
        if hit is None:
            hit = any(slots_conflict(x, y) for x in a.slots for y in b.slots)
            self.cache[key] = hit
        return hit


def _period_mask(first: int, last: int) -> int:
    """Bitmask các tiết first…last (bit k = tiết k)."""
    return ((1 << (last + 1)) - 1) ^ ((1 << first) - 1) if last >= first else 0


def _hits_fixed(schedule: Sequence[Slot], fixed: Sequence[Slot]) -> bool:
    return any(slots_conflict(a, b) for a in schedule for b in fixed)


def _feasible(domains: Sequence[Sequence[_Sec]], conflict: _Conflicts, budget: _Budget) -> list[_Sec] | None:
    """Có cách chọn 1 lớp cho MỖI học phần không trùng lịch?
    Quay lui + MRV + forward checking → 1 phương án (theo thứ tự miền)."""
    if any(not d for d in domains):
        return None
    assign: dict[int, _Sec] = {}

    def dfs(doms: dict[int, list[_Sec]]) -> bool:
        if not doms:
            return True
        k = min(doms, key=lambda i: (len(doms[i]), i))  # MRV: học phần ít lựa chọn nhất trước
        for s in doms[k]:
            if not budget.tick():
                return False
            nxt: dict[int, list[_Sec]] = {}
            for i, dom in doms.items():
                if i == k:
                    continue
                kept = [t for t in dom if not conflict(s, t)]
                if not kept:
                    break  # forward checking: 1 học phần hết lựa chọn → bỏ lớp này
                nxt[i] = kept
            else:
                assign[k] = s
                if dfs(nxt):
                    return True
        return False

    if not dfs({i: list(d) for i, d in enumerate(domains)}):
        return None
    return [assign[i] for i in range(len(domains))]


def _extend(
    witness: list[_Sec],
    domains: Sequence[Sequence[_Sec]],
    domain: Sequence[_Sec],
    conflict: _Conflicts,
    budget: _Budget,
) -> list[_Sec] | None:
    """S ∪ {c} còn xếp được không — thử nối phương án đang có với 1 lớp của c trước (thường đủ),
    không được mới tìm lại từ đầu."""
    for t in domain:
        if not any(conflict(t, w) for w in witness):
            return [*witness, t]
    return _feasible([*domains, domain], conflict, budget)


def _day_gaps(keys: Sequence[_SlotKey]) -> int:
    """Giờ trống của 1 ngày (các buổi đã sắp theo `_SlotKey`) — đúng công thức của `penalty_of`."""
    return sum(max(0, b[0] - a[1] - 1) for a, b in pairwise(keys))


class _Search:
    """Nhánh-và-cận chọn 1 lớp cho MỖI học phần — thứ tự học phần CỐ ĐỊNH (= thứ tự nguyện vọng).

    Khóa so sánh 2 phương án: (phạt, HẠNG lớp của HP 1, HẠNG lớp của HP 2, …) — hạng = vị trí của lớp trong miền của
    học phần đó sắp theo (chỗ còn TẠI LƯỢT giảm dần, mã, id) ⇒ phá hòa (3)–(4) "so theo thứ tự ưu tiên".
    Lớp con được thử theo ƯỚC LƯỢNG phạt tăng dần ("rẻ" trước → sớm có phương án tốt → cận chặt hơn), hòa thì theo hạng.
    Cắt nhánh: cận dưới của phạt > phạt đang giữ; BẰNG thì chỉ đi tiếp khi tiền tố hạng ≤ tiền tố hạng của phương án
    đang giữ (so tiền tố là CHÍNH XÁC → không phải duyệt hết các phương án hòa như khi phá hòa bằng tổng chỗ).
    Trạng thái (số buổi + các buổi theo thứ, giờ trống) cập nhật dần khi chọn/bỏ 1 lớp.
    """

    __slots__ = ("conflict", "day_count", "day_gap", "day_slots", "domains", "early0", "evening0", "gaps", "n", "prefs")

    def __init__(
        self, domains: Sequence[Sequence[_Sec]], fixed_slots: Sequence[Slot], prefs: Prefs, conflict: _Conflicts
    ) -> None:
        self.domains = [sorted(d, key=lambda t: (-t.seats, t.code, t.id)) for d in domains]
        for dom in self.domains:
            for rank, t in enumerate(dom):
                t.rank = rank
        self.n = len(self.domains)
        self.prefs = prefs
        self.conflict = conflict
        self.day_count = [0] * 10  # số buổi theo thứ (2…8) của lớp đã đăng ký + lớp đang chọn
        self.day_slots: list[list[_SlotKey]] = [[] for _ in range(10)]
        for s in fixed_slots:
            self.day_count[s["dayOfWeek"]] += 1
            self.day_slots[s["dayOfWeek"]].append((s["startPeriod"], s["endPeriod"], tuple(s["weeks"])))
        for keys in self.day_slots:
            keys.sort()
        self.day_gap = [_day_gaps(keys) for keys in self.day_slots]
        self.gaps = sum(self.day_gap)
        self.early0 = sum(1 for s in fixed_slots if is_early(s))
        self.evening0 = sum(1 for s in fixed_slots if is_evening(s))

    def _forward(self, i: int, s: _Sec, doms: list[list[_Sec]]) -> list[list[_Sec]] | None:
        """Forward checking: bỏ khỏi miền của mọi HP phía sau các lớp trùng `s`; 1 miền rỗng → None."""
        nxt = list(doms)
        for j in range(i + 1, self.n):
            kept = [t for t in doms[j] if not self.conflict(s, t)]
            if not kept:
                return None
            nxt[j] = kept
        return nxt

    def _push(self, s: _Sec) -> None:
        for day, count in s.day_counts:
            self.day_count[day] += count
            keys = self.day_slots[day]
            keys.extend(s.keys_by_day[day])
            keys.sort()
            self._regap(day)

    def _pop(self, s: _Sec) -> None:
        for day, count in s.day_counts:
            self.day_count[day] -= count
            keys = self.day_slots[day]
            for k in s.keys_by_day[day]:
                keys.remove(k)
            self._regap(day)

    def _regap(self, day: int) -> None:
        g = _day_gaps(self.day_slots[day])
        self.gaps += g - self.day_gap[day]
        self.day_gap[day] = g

    def _exact(self, early: int, evening: int) -> int:
        """Mức phạt của TKB hiện tại (lớp đã đăng ký + mọi lớp đang chọn) — bằng `penalty_of` (test T2 so oracle)."""
        p = self.prefs
        dc = self.day_count
        pen = (W_EARLY * early if p["avoidEarly"] else 0) + (W_EVENING * evening if p["avoidEvening"] else 0)
        if p["compactDays"]:
            pen += W_DAY * sum(1 for c in dc if c)
        free_day = p["freeDay"]
        if free_day is not None and dc[free_day] > 0:
            pen += W_FREE_DAY_VIOLATED
        if p["minimizeGaps"]:
            pen += W_GAP * self.gaps
        return pen

    def _bound(
        self, i: int, doms: Sequence[Sequence[_Sec]], early: int, evening: int, cap: int | None
    ) -> tuple[int, int]:
        """(cận dưới của phạt, ước lượng phạt để xếp thứ tự thử) cho MỌI phương án đầy đủ của nhánh (HP i… chưa
        chọn). Tiết sớm/buổi tối/số ngày/ngày trống chỉ TĂNG khi thêm buổi; giờ trống có thể GIẢM (buổi mới chen vào
        "lỗ") → chỉ tính phần lỗ CHẮC CHẮN còn (`_stuck_gaps`), và chỉ khi phần còn lại chưa vượt `cap` (vượt thì
        nhánh đã bị cắt, khỏi tính)."""
        p = self.prefs
        dc = self.day_count
        free_day = p["freeDay"]
        free_used = free_day is not None and dc[free_day] > 0
        lb = (W_EARLY * early if p["avoidEarly"] else 0) + (W_EVENING * evening if p["avoidEvening"] else 0)
        if free_used:
            lb += W_FREE_DAY_VIOLATED
        need_days = 0
        forced_free = False
        for j in range(i, self.n):
            dom = doms[j]
            lb += min(t.cost for t in dom)  # tiết sớm/buổi tối cộng dồn theo buổi → lấy lớp rẻ nhất của từng HP
            if p["compactDays"]:
                need = min(sum(1 for d in t.days if dc[d] == 0) for t in dom)
                need_days = max(need_days, need)  # số ngày mới ít nhất phải thêm (≥ nhu cầu của HP "khó" nhất)
            if free_day is not None and not free_used and not forced_free and all(t.free for t in dom):
                forced_free = True  # mọi lớp của 1 HP đều rơi vào ngày muốn trống
        if p["compactDays"]:
            lb += W_DAY * (sum(1 for c in dc if c) + need_days)
        if forced_free:
            lb += W_FREE_DAY_VIOLATED
        est = lb
        if p["minimizeGaps"] and self.gaps:
            est += W_GAP * self.gaps  # ước lượng: lỗ hiện có giữ nguyên
            if cap is None or lb <= cap:
                lb += W_GAP * self._stuck_gaps(i, doms)
        return lb, est

    def _stuck_gaps(self, i: int, doms: Sequence[Sequence[_Sec]]) -> int:
        """Giờ trống CHẮC CHẮN còn lại trong các "lỗ" hiện có.

        Lỗ h tiết giữa 2 buổi liên tiếp a, b chỉ nhỏ đi khi buổi của HP còn lại chen vào GIỮA (theo thứ tự sắp ⇒ bắt
        đầu trong [đầu a, đầu b]); mỗi HP góp đúng 1 lớp ⇒ lỗ còn ≥ h − Σ_HP (số tiết của lỗ mà 1 lớp của HP đó phủ
        được, lấy lớp phủ nhiều nhất). Đúng vì mỗi tiết của lỗ KHÔNG bị phủ nằm trong đúng 1 khoảng (kết thúc buổi
        trước, bắt đầu buổi sau) của dãy cuối cùng → được tính vào giờ trống (`penalty_of`)."""
        total = 0
        for day in range(10):
            if not self.day_gap[day]:
                continue
            for a, b in pairwise(self.day_slots[day]):
                hole = b[0] - a[1] - 1
                if hole <= 0:
                    continue
                hole_mask = _period_mask(a[1] + 1, b[0] - 1)
                cover = 0
                for j in range(i, self.n):
                    best_cover = 0
                    for t in doms[j]:
                        mask = 0
                        for start, slot_mask in t.slot_masks.get(day, ()):
                            if a[0] <= start <= b[0]:
                                mask |= slot_mask
                        best_cover = max(best_cover, (mask & hole_mask).bit_count())
                    cover += best_cover
                    if cover >= hole:
                        break
                total += max(0, hole - cover)
        return total

    def best(self, budget: _Budget) -> tuple[list[_Sec], int] | None:
        """Phương án tốt nhất theo khóa (phạt, hạng HP 1, hạng HP 2, …) — None nếu hết giới hạn trước lá đầu tiên."""
        n = self.n
        chosen: list[_Sec] = []
        best: list[_Sec] | None = None
        best_pen = 0
        best_ranks: tuple[int, ...] = ()

        def promising(lb: int) -> bool:
            """Nhánh (`chosen` = tiền tố) còn có thể cho phương án TỐT HƠN HẲN phương án đang giữ không?"""
            if best is None or lb < best_pen:
                return True
            if lb > best_pen:
                return False
            prefix = tuple(t.rank for t in chosen)  # cận bằng phạt đang giữ → chỉ thắng được nhờ hạng nhỏ hơn
            return prefix <= best_ranks[: len(prefix)]

        def dfs(i: int, doms: list[list[_Sec]], early: int, evening: int) -> None:
            nonlocal best, best_pen, best_ranks
            if i == n:
                pen = self._exact(early, evening)
                ranks = tuple(t.rank for t in chosen)
                if best is None or (pen, ranks) < (best_pen, best_ranks):
                    best, best_pen, best_ranks = list(chosen), pen, ranks
                return
            children: list[tuple[int, int, int, _Sec, list[list[_Sec]]]] = []
            for s in doms[i]:
                if not budget.tick():
                    return
                nxt = self._forward(i, s, doms)
                if nxt is None:
                    continue
                self._push(s)
                lb, est = self._bound(
                    i + 1, nxt, early + s.early, evening + s.evening, None if best is None else best_pen
                )
                self._pop(s)
                children.append((est, lb, s.rank, s, nxt))
            children.sort(key=lambda c: c[:3])
            for _est, lb, _rank, s, nxt in children:
                chosen.append(s)
                if promising(lb):
                    self._push(s)
                    dfs(i + 1, nxt, early + s.early, evening + s.evening)
                    self._pop(s)
                chosen.pop()

        dfs(0, self.domains, self.early0, self.evening0)
        return None if best is None else (best, best_pen)

    def has_tie(self, best_ids: Sequence[str], best_pen: int, limit: int) -> bool | None:
        """Có phương án KHÁC cùng mức phạt tối ưu không (quy tắc phá hòa quyết định)? None = hết giới hạn, chưa biết."""
        budget = _Budget(limit, None)
        n = self.n
        target = tuple(best_ids)
        chosen: list[_Sec] = []
        hit = False

        def dfs(i: int, doms: list[list[_Sec]], early: int, evening: int) -> None:
            nonlocal hit
            if i == n:
                if tuple(t.id for t in chosen) != target and self._exact(early, evening) == best_pen:
                    hit = True
                return
            for s in doms[i]:
                if hit or not budget.tick():
                    return
                nxt = self._forward(i, s, doms)
                if nxt is None:
                    continue
                self._push(s)
                chosen.append(s)
                lb, _ = self._bound(i + 1, nxt, early + s.early, evening + s.evening, best_pen)
                if lb <= best_pen:
                    dfs(i + 1, nxt, early + s.early, evening + s.evening)
                chosen.pop()
                self._pop(s)

        dfs(0, self.domains, self.early0, self.evening0)
        if hit:
            return True
        return None if budget.truncated else False


def best_sections(
    domains: Sequence[Sequence[SectionRef]],
    fixed_slots: Sequence[Slot],
    prefs: Prefs,
    remaining: Mapping[str, int],
    *,
    node_limit: int = DEFAULT_NODE_LIMIT,
) -> SectionsResult:
    """Chọn 1 lớp cho MỖI học phần (miền = lớp chọn được, theo thứ tự học phần truyền vào):
    phạt nhỏ nhất, phá hòa công bố. Bước B của `best_bundle`; đối chiếu giá trị tối ưu với `buildSchedules`
    của T5.04 (`npm run parity`)."""
    if any(not d for d in domains):
        return {"sectionIds": None, "penalty": 0, "seats": 0, "explored": 0, "truncated": False}
    budget = _Budget(node_limit, None)
    doms = [[_Sec(s, max(0, remaining.get(s["id"], 0)), prefs) for s in d] for d in domains]
    found = _Search(doms, fixed_slots, prefs, _Conflicts(None)).best(budget)
    if found is None:
        return {"sectionIds": None, "penalty": 0, "seats": 0, "explored": budget.used, "truncated": budget.truncated}
    secs, pen = found
    return {
        "sectionIds": [t.id for t in secs],
        "penalty": pen,
        "seats": sum(t.seats for t in secs),
        "explored": budget.used,
        "truncated": budget.truncated,
    }


def best_bundle(
    participant: Participant,
    market: Market,
    remaining: Mapping[str, int],
    *,
    node_limit: int = DEFAULT_NODE_LIMIT,
    should_stop: Callable[[], bool] | None = None,
    detect_ties: bool = True,
    conflict_cache: ConflictCache | None = None,
) -> BundleResult:
    """Gói lớp tốt nhất của `participant` với chỗ còn `remaining` (TẠI LƯỢT). Không sửa `remaining`."""
    prefs = participant["prefs"]
    conflict = _Conflicts(conflict_cache)
    budget = _Budget(node_limit, should_stop)
    fixed_slots = [s for f in participant["fixed"] for s in f["schedule"]]
    fixed_courses = {f["courseId"] for f in participant["fixed"]}
    credits = sum(f["credits"] for f in participant["fixed"])
    seats_at_turn: dict[str, int] = {}
    unassigned: list[Unassigned] = []
    chosen_ids: list[str] = []
    chosen_domains: list[list[_Sec]] = []
    witness: list[_Sec] = []
    listed: set[str] = set()

    # ---- bước A: tập học phần tham lam theo thứ tự ưu tiên
    for wish in participant["courses"]:
        cid = wish["courseId"]
        course = market["courses"].get(cid)
        pinned = set(wish["sectionIds"])
        accepted = [s for s in market["open"].get(cid, []) if not pinned or s["id"] in pinned]
        for s in accepted:
            seats_at_turn[s["id"]] = max(0, remaining.get(s["id"], 0))
        duplicate = cid in fixed_courses or cid in listed
        listed.add(cid)
        if course is None or not accepted:
            unassigned.append({"courseId": cid, "code": "CLASS_NOT_AVAILABLE"})
            continue
        if duplicate:
            unassigned.append({"courseId": cid, "code": "DUPLICATE_COURSE"})
            continue
        prereq = check_prerequisites(course["prerequisites"], participant["scores"])
        if prereq["ok"] is False:
            unassigned.append({"courseId": cid, "code": "PREREQUISITE_NOT_MET", "message": prereq["message"]})
            continue
        with_seats = [s for s in accepted if seats_at_turn[s["id"]] > 0]
        if not with_seats:
            unassigned.append({"courseId": cid, "code": "CLASS_FULL"})
            continue
        if credits + course["credits"] > market["maxCredits"]:
            unassigned.append({"courseId": cid, "code": "CREDIT_LIMIT_EXCEEDED"})
            continue
        domain = [
            _Sec(s, seats_at_turn[s["id"]], prefs) for s in with_seats if not _hits_fixed(s["schedule"], fixed_slots)
        ]
        if not domain:
            unassigned.append(
                {"courseId": cid, "code": "SCHEDULE_CONFLICT", "conflictCourseIds": [], "conflictFixed": True}
            )
            continue
        extended = _extend(witness, chosen_domains, domain, conflict, budget)
        if extended is None:
            if budget.truncated:
                unassigned.append({"courseId": cid, "code": "SEARCH_LIMIT"})
            else:
                always = [
                    other
                    for other, other_domain in zip(chosen_ids, chosen_domains, strict=True)
                    if all(conflict(a, b) for a in domain for b in other_domain)
                ]
                unassigned.append(
                    {"courseId": cid, "code": "SCHEDULE_CONFLICT", "conflictCourseIds": always, "conflictFixed": False}
                )
            continue
        chosen_ids.append(cid)
        chosen_domains.append(domain)
        credits += course["credits"]
        witness = extended

    # ---- bước B: lớp cho tập đã chọn (nhánh-và-cận)
    chosen: list[_Sec] = []
    tie: bool | None = False if detect_ties else None
    if chosen_domains:
        search = _Search(chosen_domains, fixed_slots, prefs, conflict)
        found = search.best(budget)
        # hết giới hạn trước khi tới lá đầu tiên → vẫn có phương án KHẢ THI từ bước A
        chosen = witness if found is None else found[0]
        if detect_ties:
            tie = None
            if found is not None and not budget.truncated:
                tie = search.has_tie([t.id for t in chosen], found[1], TIE_NODE_LIMIT)
    picks: list[Pick] = [{"courseId": cid, "sectionId": t.id} for cid, t in zip(chosen_ids, chosen, strict=True)]
    return {
        "picks": picks,
        "unassigned": unassigned,
        "penalty": penalty_of(fixed_slots + [x for t in chosen for x in t.slots], prefs),
        "seats": sum(t.seats for t in chosen),
        "seatsAtTurn": seats_at_turn,
        "explored": budget.used,
        "truncated": budget.truncated,
        "tie": tie,
    }
