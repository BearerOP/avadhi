import Link from "next/link";
import EmptyState from "../../components/app/EmptyState";
import { button } from "../../components/ui/styles";

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col">
      <EmptyState
        as="h1"
        drawing="missing"
        title="This page does not exist"
        action={
          <Link href="/" className={button.secondary}>
            Back to Avadhi
          </Link>
        }
      >
        The link may be old, or the address mistyped.
      </EmptyState>
    </main>
  );
}
