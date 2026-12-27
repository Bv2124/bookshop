/** Re-mounts on every navigation, so each page fades in instead of snapping in.
 *  Opacity only (see .anim-page-in in globals.css). */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="anim-page-in">{children}</div>;
}
