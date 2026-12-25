// platform-web/formats (L7, PLT; US-52b): what the browser answers about the formats Diagnostics
// lists. An entry of its own (`@salon/platform-web/formats`): only the report's lazy part uses it
// (apps/web/src/device-report.ts), and from the package's main entry it would be downloaded first.
export { askFormats, type FormatScope } from './ask-formats.ts';
