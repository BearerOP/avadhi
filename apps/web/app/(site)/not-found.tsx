import Link from "next/link";
import { button } from "../../components/ui/styles";

export default function NotFound() {
  return (
    <main className="grid flex-1 place-items-center px-6 py-24 text-center">
      <div>
        <p className="font-mono text-sm text-muted-foreground">404</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">This page does not exist</h1>
        <p className="mt-2 text-sm text-muted-foreground">The link may be old, or the address mistyped.</p>
        <Link href="/" className={`${button.secondary} mt-6`}>
          Back to Avadhi
        </Link>
      </div>
    </main>
  );
}
