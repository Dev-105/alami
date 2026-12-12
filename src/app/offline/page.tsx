'use client';
import { TopBar } from '@/components/TopBar';
import { NetworkBanner } from '@/components/NetworkBanner';

export default function OfflinePage() {
  return (
    <>
      <TopBar />
      <main className="mx-auto max-w-md px-4 py-10">
        <NetworkBanner
          variant="client"
          offline
          onRetry={() => {
            if (navigator.onLine) location.reload();
          }}
        />
      </main>
    </>
  );
}
