import upang from '../../../public/branding/upang-urdaneta.png?inline';
import phinma from '../../../public/branding/phinma.png?inline';
export function defaultHeaderLogos() {
  const asset = (url: string) => Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0));
  return [
    { bytes: asset(upang), mime: 'image/png', side: 'left' as const, name: 'UPang Urdaneta' },
    { bytes: asset(phinma), mime: 'image/png', side: 'right' as const, name: 'PHINMA' },
  ];
}
