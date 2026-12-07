"use client";

import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  action,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-6 flex flex-wrap items-end justify-between gap-3", className)}>
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function BackButton({ fallback = "/", className }: { fallback?: string; className?: string }) {
  const router = useRouter();
  return (
    <Button
      variant="secondary"
      size="icon-lg"
      className={cn("rounded-full shadow-md", className)}
      aria-label="Retour"
      onClick={() => (history.length > 1 ? router.back() : router.push(fallback))}
    >
      <ChevronLeft className="size-5" />
    </Button>
  );
}

export function NotFound({ what }: { what: string }) {
  return (
    <div className="mx-auto max-w-md px-6 py-20 text-center">
      <h1 className="text-xl font-semibold">{what} introuvable</h1>
      <p className="mt-2 text-sm text-muted-foreground">Il a peut-être été supprimé.</p>
    </div>
  );
}
