import { SearchX } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";

export default function NotFound() {
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="w-full max-w-lg rounded-xl border border-line bg-white shadow-xs">
        <EmptyState
          icon={SearchX}
          title="We couldn't find that"
          description="The page or record doesn't exist, or the link is out of date."
          action={<ButtonLink href="/super-admin/dashboard" variant="secondary">Back to dashboard</ButtonLink>}
        />
      </div>
    </div>
  );
}
