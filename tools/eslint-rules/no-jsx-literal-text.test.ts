import { noJsxLiteralText } from './no-jsx-literal-text.ts';
import { run, syntaxTester } from './test-support.ts';

const VIEW = 'packages/ui/src/features/live/view.tsx';
const view = (code: string) => ({ code, filename: VIEW });
const text = { messageId: 'text' as const };
const attribute = (name: string) => ({ messageId: 'attribute' as const, data: { name } });

run(syntaxTester(), 'salon/no-jsx-literal-text', noJsxLiteralText, {
  valid: [
    // Text from the catalogue, provider text from expressions (US-61 AC1, AC4).
    view("const a = <p>{t('player.busy.title')}</p>;"),
    view('const a = <span dir="auto">{item.title}</span>;'),
    // No letters: separators, numbers and whitespace.
    view('const a = <span>{index} / {total}</span>;'),
    view('const a = <span> · </span>;'),
    view('const a = <p>{count}</p>;'),
    view('const a = <>{"  "}</>;'),
    // Props that are not read by people.
    view('const a = <div role="button" class="row" data-id="row-1" dir="auto" />;'),
    view('const a = <button aria-label={t(\'player.play\')} type="button" />;'),
    view("const a = <input placeholder={t('search.hint')} />;"),
    // A prop outside the list, unless the options add it.
    view('const a = <x-tip tooltip="Hi" />;'),
  ],
  invalid: [
    { ...view('const a = <p>Play</p>;'), errors: [text] },
    { ...view('const a = <p>Lecture en cours</p>;'), errors: [text] },
    { ...view('const a = <p>مباشر</p>;'), errors: [text] },
    { ...view("const a = <p>{'Play'}</p>;"), errors: [text] },
    { ...view('const a = <p>{`Episode ${n}`}</p>;'), errors: [text] },
    { ...view("const a = <p>{busy ? 'Busy' : t('ok')}</p>;"), errors: [text] },
    { ...view("const a = <p>{label || 'Untitled'}</p>;"), errors: [text] },
    { ...view('const a = <button aria-label="Play" />;'), errors: [attribute('aria-label')] },
    { ...view('const a = <img alt="Poster" src={poster} />;'), errors: [attribute('alt')] },
    {
      ...view("const a = <button title={paused ? 'Play' : 'Pause'} />;"),
      errors: [attribute('title'), attribute('title')],
    },
    { ...view("const a = <input placeholder={'Search'} />;"), errors: [attribute('placeholder')] },
    {
      ...view('const a = <x-tip tooltip="Hi" />;'),
      options: [{ attributes: ['tooltip'] }],
      errors: [attribute('tooltip')],
    },
  ],
});
