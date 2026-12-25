/** One question in the middle of an otherwise empty page. */
export default function CenterCard({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-16 sm:px-6">
      <div className="rounded-2xl border border-border bg-surface p-6">{children}</div>
    </main>
  );
}
