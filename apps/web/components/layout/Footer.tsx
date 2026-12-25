import Logo from "./Logo";

export default function Footer() {
  return (
    <footer className="border-t border-border/70">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-6 text-sm text-muted-foreground sm:px-6">
        <p className="flex items-center gap-2">
          <Logo className="size-4" />
          Avadhi watches your sites and tells the right people.
        </p>
        <p className="flex items-center gap-4">
          <a
            href="https://github.com/BearerOP/avadhi"
            target="_blank"
            rel="noreferrer"
            className="transition-colors hover:text-foreground"
          >
            GitHub
          </a>
          <a
            href="https://www.bearerop.in/?utm_source=avadhi"
            target="_blank"
            rel="noreferrer"
            className="transition-colors hover:text-foreground"
          >
            Built by BearerOP
          </a>
        </p>
      </div>
    </footer>
  );
}
