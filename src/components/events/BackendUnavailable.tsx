import { AlertIcon } from "./icons";

// Rendered instead of the results grid when GET /v1/opportunities itself
// failed (network error, non-2xx, or a malformed response) — a distinct
// state from "zero results matched your filters" (see EmptyState), so the
// user isn't told there's simply nothing to find when the real problem is
// that the backend couldn't be reached.
export default function BackendUnavailable({ message }: { message: string }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-line bg-surface py-20 text-center lg:py-28">
      <span className="flex size-14 items-center justify-center rounded-full bg-page-secondary text-ink-muted">
        <AlertIcon className="size-5" />
      </span>
      <h3 className="mt-6 text-[20px] font-semibold text-ink lg:text-[22px]">Couldn&rsquo;t load events.</h3>
      <p className="mt-2 max-w-[360px] text-[15px] leading-relaxed text-ink-secondary">{message}</p>
    </div>
  );
}
