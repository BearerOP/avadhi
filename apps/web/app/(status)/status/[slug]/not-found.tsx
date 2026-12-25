export default function StatusPageNotFound() {
  return (
    <div className="grid min-h-dvh place-items-center px-6 text-center">
      <div>
        <h1 className="text-xl font-semibold">There is no status page at this address</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          It may have been renamed or removed. Check the link with whoever shared it.
        </p>
      </div>
    </div>
  );
}
