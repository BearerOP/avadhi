import { notFound } from "next/navigation";

// Any address nothing else answers lands here, so it gets the site's own
// "not found" page, with the navigation around it.
export default function Missing() {
  notFound();
}
