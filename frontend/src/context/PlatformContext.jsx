import { createContext, useContext, useMemo } from 'react';
import { isPlatform } from '@ionic/react';

const PlatformContext = createContext(null);

export const PlatformProvider = ({ children }) => {
    const platform = useMemo(() => ({
        isIOS: isPlatform('ios'),
        isAndroid: isPlatform('android'),
        isDesktop: isPlatform('desktop'),
        isMobile: isPlatform('ios') || isPlatform('android'),
    }), []);

    return (
        <PlatformContext.Provider value={platform}>
            {children}
        </PlatformContext.Provider>
    );
};

export const usePlatform = () => useContext(PlatformContext);
