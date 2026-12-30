export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export type Tone = 'ink' | 'plain' | 'gave' | 'got' | 'danger' | 'quiet';
const TONE: Record<Tone, string> = {
  ink: 'bg-petrol text-white hover:bg-petrol-deep', plain: 'bg-white text-body border border-line hover:border-muted/60 hover:bg-paper',
  gave: 'bg-gave text-white hover:brightness-90', got: 'bg-got text-white hover:brightness-90', danger: 'bg-white text-gave border border-gave/30 hover:bg-gave-soft',
  quiet: 'text-petrol hover:bg-petrol-soft',
};
/** Button look, shared by real buttons and links. Kept out of ui.tsx so server-rendered pages can use it. */
export const btn = (tone: Tone = 'ink', small = false) => cx('inline-flex items-center justify-center gap-2 rounded-lg font-semibold whitespace-nowrap transition-colors active:translate-y-px disabled:opacity-45 cursor-pointer disabled:cursor-default', small ? 'h-9 px-3.5 text-[15px]' : 'h-11 px-5', TONE[tone]);
