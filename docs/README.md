# Project documentation

- [Project Charter](project-charter.md): bản Charter v1.7 hiện hành của đề tài D6 (đã hợp nhất bản cập nhật đăng nhập OTP cho cả sinh viên và thủ thư).
- `requirements/`: scope, requirements, and use cases. The active SRS is [`requirements/srs.md`](requirements/srs.md) (version 1.9, approved by the project lead for internal work; native Kotlin build/runtime and library confirmation remain required before their respective validation/deployment).
- `architecture/`: system design, data model, and API contracts.
- `decisions.md`: records of important technical decisions.
- [Testing strategy](guides/testing-strategy.md): chiến lược kiểm thử tổng thể (White-box, Black-box, Integration, E2E) và ánh xạ với thư mục `tests/`.
- [Test plan](test-plan.md): system test scope, TC-01–TC-17 plus Portal TC-25,
  test-data guidance,
  entry/exit criteria, responsive strategy/device matrix (§7), and results
  template; [UI test cases](ui-test-plan.md) are separate, as are the
  [SEAT-30 acceptance criteria](acceptance-criteria-sprint-4.md) and
  [test report](test-report.md).
- [Collaboration conventions](conventions.md): branch/commit/PR, evidence and
  sensitive-data rules.
- `meeting-notes/` and `reports/`: project records; meeting minutes are added
  only when supported by source notes, and no 2026-11-06 minutes were created
  because verified meeting notes were unavailable.
