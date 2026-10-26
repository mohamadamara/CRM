import { SearchX } from "lucide-react";
import { Card, EmptyState, LinkButton } from "@/components/ui/primitives";

export default function NotFound() {
  return (
    <Card>
      <EmptyState
        icon={<SearchX />}
        title="Not found"
        description="This record doesn't exist, was removed, or you don't have access to it."
        action={<LinkButton href="/overview">Back to overview</LinkButton>}
      />
    </Card>
  );
}
