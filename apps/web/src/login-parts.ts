// What the login form and the phone's sending screen use, a lazy chunk (04 B7): smart paste's reader
// (CHORE-SIZE-17), and the check with what its card offers (CHORE-BUDGET-3). Both screens ask for it as
// they open (session.ts `pasteReader`), so a press finds it there. With it, the session of a browser that
// keeps nothing, which the root asks for at start in place of the saved one.
export { savedCheck } from './login-check.ts';
export { createPageSession } from './page-session.ts';
export { pasteReaderOver } from './paste-reader.ts';
