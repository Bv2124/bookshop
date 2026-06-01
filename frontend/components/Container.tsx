/** Standard page width + padding wrapper for the content pages. */
export default function Container({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`mx-auto max-w-5xl px-4 py-8 ${className}`}>{children}</div>
  );
}
