# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/). Nothing is published before 1.0.0.

## [Unreleased]

### Added

- The engine's frame: its entries, the settings table, the shared operations (settings, first start, search,
  transfer, sample, reports, outputs), the program shell and the host. The data file, its journal, the documents
  and the backups are encrypted; the program has no login, and says so.
- `party`: people's and animals' files, owners, relatives, institutions, policies, groups, the account, duplicates
  and their merge. `attachments`, `consent` (texts with their versions, decisions that are never assumed), `forms`
  (templates, scores, measurements with formulas, code list, own fields), `staff` (hours, handover), `services`
  (services, packages, institutions' prices and shares), `retention` (periods, destruction and its record, done again
  after an older backup is restored), `outputs`, `transfer`.
- Requires @handijitcom/data ^2.11.1, @handijitcom/engine-kit ^2.6.0, @handijitcom/app-kit ^7.8.0,
  @handijitcom/domain-attachment ^1.7.0 and @handijitcom/ui ^4.18.3.
