import Link from 'next/link';
import { APP_NAME } from './format';
import { at } from './site';
export function Brand({ light, href = '/' }: { light?: boolean; href?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <Link href={href} className={`flex items-center gap-2.5 text-[19px] font-bold tracking-tight ${light ? 'text-white' : ''}`}><img src={at('/icon.svg')} alt="" width={32} height={32} className={light ? 'rounded-lg ring-1 ring-white/25' : ''} />{APP_NAME}</Link>;
}
