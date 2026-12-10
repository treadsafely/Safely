import {
    deepEqual,
    Navigate,
    useChildMatches,
    useNavigate,
    useRouteContext,
    useSearch
} from '@tanstack/react-router';
import type { FC } from 'react';
import { Suspense, useMemo } from 'react';

import { useHasPortfolio } from '@safely/ux';
import type { DevConfig, MainLocation } from '@safely/web-ui';
import { DevConfigProvider, LogsSection, MainPage } from '@safely/web-ui';

import { toMainLocation, toMainRouteTarget } from './main-location';
import { SecuritySection, useDeepLinks } from '../features';
import { platform } from '../platform';
import { ROUTE, sSettingsParams, useDesktopLayerSynchronousGlobalStorage } from '../shared';

const MainScreenContent: FC = () => {
    const { hasWindowControls, isFullScreen } = useRouteContext({ from: '__root__' });
    const navigate = useNavigate();
    const hasPortfolio = useHasPortfolio();

    const { value: devToken, set, remove } = useDesktopLayerSynchronousGlobalStorage('devToken');
    const sidebarWidth = useDesktopLayerSynchronousGlobalStorage('sidebarWidth');
    const devConfig = useMemo<DevConfig>(
        () => ({
            devToken,
            setDevToken: value => (value === null ? remove() : set(value))
        }),
        [devToken, set, remove]
    );

    const search = useSearch({ from: '/main' });
    const child = useChildMatches({ select: matches => matches[0] });
    const location = toMainLocation({
        path: child?.fullPath ?? ROUTE.main,
        params: sSettingsParams.parse(child?.params ?? {}),
        search
    });

    const onNavigate = (next: MainLocation): void => {
        const isSameView = deepEqual(next.view, location.view);

        void navigate({ ...toMainRouteTarget(next), replace: isSameView });
    };

    useDeepLinks(target => onNavigate(target.location));

    const isWalletSectionWithoutPortfolio =
        !hasPortfolio && location.view.kind === 'settings' && location.view.section === 'wallet';

    if (isWalletSectionWithoutPortfolio) {
        return (
            <Navigate to={ROUTE.settings} params={{ section: 'account' }} search={search} replace />
        );
    }

    return (
        <DevConfigProvider value={devConfig}>
            <MainPage
                location={location}
                onNavigate={onNavigate}
                hasWindowControls={hasWindowControls}
                isFullScreen={isFullScreen}
                sidebarWidth={sidebarWidth.value ?? undefined}
                onSidebarWidthChange={sidebarWidth.set}
                security={<SecuritySection />}
                logs={<LogsSection store={platform.logs} />}
            />
        </DevConfigProvider>
    );
};

export const MainScreen: FC = () => (
    <Suspense fallback={null}>
        <MainScreenContent />
    </Suspense>
);
