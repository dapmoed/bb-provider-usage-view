# Provider usage (custom)

A local BB plugin based on the built-in Provider Usage plugin. It keeps provider/account/machine selection, refresh, usage-limit details, status handling, and the sidebar disclosure, and adds a display setting for quota windows:

- **Остаток** (default): displays `100% - usedPercent`; the progress bar shows the same remaining share.
- **Израсходовано**: displays the provider-reported `usedPercent` and the consumed share.

For cost-based windows, remaining mode shows the unused amount (`limit - used`) and progress reflects the remaining percentage. Warning colors continue to follow the underlying consumed percentage.

Kimi Code is included through the installed `kimi-code` provider plugin. Its provider bridge collects the 5-hour, weekly (legacy plans), and monthly windows reported by Kimi; credentials stay inside the provider bridge.

## Install locally

From this directory, run `bb plugin install . --yes`. The plugin has a separate id, `provider-usage-remaining`, so it can run alongside BB's built-in Provider Usage. Its mode is configured in Settings → Plugins → Provider usage (custom) → Configuration.

Build after changing source with `bb plugin build`; use `bb plugin reload provider-usage-remaining` to load the new bundle.

## Source and license

Adapted from [get-bb/bb `plugins/provider-usage`](https://github.com/get-bb/bb/tree/main/plugins/provider-usage), with shared UI components from the same repository. Original MIT copyright and license are in [LICENSE](LICENSE).
