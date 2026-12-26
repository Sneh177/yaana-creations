import type { Metadata } from 'next';
import { SearchX } from 'lucide-react';
import { ButtonLink, EmptyState, Panel } from '@/components/ui';
import { getTr } from '@/i18n/server';

export const metadata: Metadata = { title: 'Page not found' };

export default async function NotFound() {
  const tr = await getTr();
  return <main className="mx-auto max-w-xl px-4 pt-12"><Panel><EmptyState icon={SearchX} title={tr('This page was not found')} action={<ButtonLink href="/" variant="secondary">{tr('Go to start')}</ButtonLink>}>{tr('The link may be old or mistyped.')}</EmptyState></Panel></main>;
}
