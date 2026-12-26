'use client';
// Scan a barcode with the camera (BAR-02), using the browser's own barcode reader. The picture is never stored (SEC-19).
import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui';
import { useTr } from '@/i18n/client';

interface Detector { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> }
type DetectorClass = new (o: { formats: string[] }) => Detector;

export function CameraScan({ onCode }: { onCode: (code: string) => void }) {
  const tr = useTr();
  const video = useRef<HTMLVideoElement>(null);
  const done = useRef(onCode);
  useEffect(() => { done.current = onCode; });
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let stream: MediaStream | undefined, timer: ReturnType<typeof setTimeout>, stopped = false;
    const stop = () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
    (async () => {
      // shortcut: works where the browser has BarcodeDetector (Chrome on Android); add a decoder library if iPhones must scan.
      const Reader = (window as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
      if (!Reader || !navigator.mediaDevices) return setProblem('This browser can’t read barcodes with the camera. Use a barcode scanner, or type the digits under the barcode.');
      try {
        const reader = new Reader({ formats: ['ean_13', 'ean_8', 'upc_a'] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stopped) return stop(); // closed while the permission question was open
        video.current!.srcObject = stream;
        await video.current!.play();
        const look = async () => {
          const found = await reader.detect(video.current!).catch(() => []);
          if (stopped) return;
          if (found[0]) { stop(); done.current(found[0].rawValue); } else timer = setTimeout(look, 200);
        };
        await look();
      } catch (e) {
        if (stopped) return;
        stop();
        setProblem((e as Error).name === 'NotAllowedError' ? 'Camera access is blocked. Allow the camera for this site in your browser, then try again.' : 'The camera could not be started. Check that no other app is using it.');
      }
    })();
    return stop;
  }, []);

  if (problem) return <Alert tone="warn">{tr(problem)}</Alert>;
  return (
    <div className="grid gap-2">
      <video ref={video} muted playsInline aria-label={tr('Camera view')} className="aspect-[4/3] w-full rounded-md bg-ink object-cover" />
      <p className="text-sm text-ink-2">{tr('Hold the barcode flat in front of the camera.')}</p>
    </div>
  );
}
