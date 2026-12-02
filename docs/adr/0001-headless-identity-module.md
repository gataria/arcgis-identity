# Headless ArcGIS identity module

The extracted identity module renders no UI. It owns authentication, the authorization gate, token refresh, and session persistence, and exposes them through a React provider plus hooks; the host app renders every modal, toast, spinner, and string.

We chose this over shipping a default UI (e.g. the current HeroUI modals and next-intl copy) because the module must drop into apps with different design systems and i18n stacks, and any bundled UI would re-couple it to one. A convenience UI package can be built separately later if wanted.
