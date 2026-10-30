Provider subscription limits with a remaining/used display setting.

## What you get

- A sidebar usage card with provider, account, and machine selection.
- Provider usage refresh and usage-limit details, matching BB's built-in
  Provider Usage plugin.
- A setting shared by the sidebar card and Usage settings page: **Остаток**
  (default) or **Израсходовано**.

## How it works

The plugin reads the same provider usage data as BB's built-in plugin. In
remaining mode, it displays `100% - usedPercent`; in used mode, it displays the
provider-reported `usedPercent`. Cost-based windows use the remaining amount
(`limit - used`) in remaining mode. Warning colors still reflect consumed usage.

The source is adapted from BB's open-source Provider Usage plugin. See
[README.md](README.md) and [LICENSE](LICENSE) for setup and license details.
