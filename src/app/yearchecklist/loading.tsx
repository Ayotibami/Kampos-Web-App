export default function Loading() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface" aria-busy="true">
      <span className="h-9 w-9 animate-spin rounded-full border-4 border-brand/20 border-t-brand" aria-label="Loading" />
    </div>
  );
}
