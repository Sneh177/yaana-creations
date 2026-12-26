import 'server-only';
import { cookies } from 'next/headers';
import { gu } from './gu';
import { isLang, LANG_COOKIE, translator, type Lang } from './translate';

export async function getLang(): Promise<Lang> { const l = (await cookies()).get(LANG_COOKIE)?.value; return isLang(l) ? l : 'en'; }
export const getDict = async () => ((await getLang()) === 'gu' ? gu : null);
export const getTr = async () => translator(await getDict());
/** `export const generateMetadata = titled('Products')`: the browser tab in the chosen language. */
export const titled = (title: string) => async () => ({ title: (await getTr())(title) });
