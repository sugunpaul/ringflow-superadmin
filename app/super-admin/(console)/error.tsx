"use client";

import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/states";

/** Shown when a console page fails to render. No error details reach the browser. */
export default function ConsoleError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="rounded-xl border border-line bg-white shadow-xs">
      <ErrorState description="Something went wrong loading this page. Try again; if it keeps happening, check the server logs." />
      <div className="flex justify-center pb-8">
        <Button variant="secondary" onClick={reset}>
          <RotateCcw aria-hidden className="size-4" /> Try again
        </Button>
      </div>
    </div>
  );
}
