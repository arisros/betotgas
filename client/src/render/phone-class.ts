/**
 * The graphics chips of Android phones that cost about 10 million rupiah or more when new: Snapdragon 8, Dimensity 9000,
 * Galaxy S and Pixel. A browser does not tell the price or reliably the model, but it does tell the chip.
 */
const FLAGSHIP_CHIPS = [/Adreno \(TM\) (7[345]0|8[3-9]\d)\b/, /Immortalis/, /Mali-G71[05]\b/, /Mali-G\d-Ultra/, /Xclipse 9\d\d\b/, /DXT-48-1536/];

/** Whether a phone gets light graphics unless its rider picks another level. iPhones all give the same chip name, so they never do. */
export const isModestPhone = (userAgent: string, chip: string): boolean =>
  /Android/.test(userAgent) && !FLAGSHIP_CHIPS.some((name) => name.test(chip));

export function chipOf(context: WebGLRenderingContext | WebGL2RenderingContext): string {
  const details = context.getExtension("WEBGL_debug_renderer_info");
  return String(context.getParameter(details ? details.UNMASKED_RENDERER_WEBGL : context.RENDERER));
}
