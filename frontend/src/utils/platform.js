export { isPlatform } from '@ionic/react';

export const isIOS = () => isPlatform('ios');
export const isAndroid = () => isPlatform('android');
export const isDesktop = () => isPlatform('desktop');
export const isMobile = () => isPlatform('ios') || isPlatform('android');
