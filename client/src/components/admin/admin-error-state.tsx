"use client";

import SmoothButton from "@/components/smooth-button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

interface AdminErrorStateProps {
  message: string;
}

export default function AdminErrorState({ message }: AdminErrorStateProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const handleRetry = () => {
    startTransition(() => {
      router.refresh();
    });
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-brand-brown px-4 py-12">
      <Card className="w-full max-w-md border-accent bg-background py-6 text-foreground shadow-sm sm:py-8">
        <CardHeader className="px-6 sm:px-8">
          <CardTitle className="font-serif text-xl font-semibold text-foreground">
            <h1>Admin temporarily unavailable</h1>
          </CardTitle>
          <CardDescription className="font-sans text-sm text-muted-foreground">
            Could not verify your Owner session with the server.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 px-6 sm:px-8">
          <div
            className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 font-sans text-destructive text-sm"
            role="alert"
          >
            {message}
          </div>
          <SmoothButton
            aria-busy={isPending}
            className="w-full font-sans font-semibold text-sm"
            disabled={isPending}
            onClick={handleRetry}
            size="lg"
            type="button"
            variant="default"
          >
            {isPending ? "Retrying…" : "Retry"}
          </SmoothButton>
        </CardContent>
      </Card>
    </main>
  );
}
