'use client';
import { TriangleAlert } from 'lucide-react';
import { Button, EmptyState, Panel } from '@/components/ui';
import { useTr } from '@/i18n/client';

/** Shown when a page could not load. No technical details: they are in the server log. */
export default function ErrorPage() {
  const tr = useTr();
  return <main className="mx-auto max-w-xl px-4 pt-12"><Panel><EmptyState icon={TriangleAlert} title={tr('This page could not load')} action={<Button onClick={() => location.reload()}>{tr('Try again')}</Button>}>{tr('Check your internet connection. Bills you already finished are saved.')}</EmptyState></Panel></main>;
}
