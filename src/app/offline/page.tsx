'use client';
import { TopBar } from '@/components/TopBar';
import { NetworkBanner } from '@/components/NetworkBanner';
import { useCooldown } from '@/lib/hooks';

export default function OfflinePage() {
  const cd = useCooldown();
  return (
    <>
      <TopBar />
      <main className="mx-auto max-w-md px-4 py-10">
        <NetworkBanner
          variant="client"
          offline
          cooldownLeft={cd.left}
          onRetry={() => {
            cd.start();
            if (navigator.onLine) location.reload();
          }}
        />
      </main>
    </>
  );
}
