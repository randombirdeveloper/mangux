import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import {
  ActionCard,
  Badge,
  Button,
  Dialog,
  ErrorBanner,
  SectionHeader,
  Select,
  Sheet,
  Switch,
  TextInput,
  useResponsiveLayout,
  type SelectOption,
} from '@/components/ui';
import { useAgePolicyStore, useAuth } from '@/features/auth';
import { resolveAppErrorTranslation } from '@/features/catalog';
import { CsvImportSheet } from '@/features/library/csv-import-sheet';
import { useLibraryOutboxSummary } from '@/features/library';
import {
  changeUiLanguage,
  formatLocalizedDate,
  useLanguagePreferences,
  type ContentLanguage,
  type DiscoveryRegion,
} from '@/i18n';
import { appConfig } from '@/lib/config';
import { isBetaTelemetryOptedIn, setBetaTelemetryOptIn } from '@/lib/observability';
import {
  resolveTheme,
  useTheme,
  useThemePreferences,
  type LargeTextScale,
  type ReduceMotionPreference,
} from '@/theme';
import type {
  AccentColor,
  AppError,
  DarkSurface,
  LightSurface,
  ThemeMode,
  UiLanguage,
} from '@/types';

import { AccountDataRemoteError, type AccountDeletionStatusResult } from './account-data-remote';
import { CreditsSection } from './credits-section';
import { deliverExportJson } from './export-delivery';
import {
  ACCOUNT_DELETION_CONFIRMATION_WORD,
  isAccountDeletionConfirmed,
  useAccountData,
} from './use-account-data';

function resolveUiLocale(language: string): UiLanguage {
  return language.startsWith('tr') ? 'tr' : 'en';
}

const ACCENT_OPTIONS: readonly AccentColor[] = ['red', 'blue', 'cyan', 'orange'];

export interface SettingsScreenProps {
  readonly onNavigateProfile?: () => void;
  readonly onNavigateSignIn?: () => void;
  readonly onSignedOut?: () => void;
  readonly onAccountDeleted?: () => void;
  readonly onBack?: () => void;
}

export function SettingsScreen({
  onNavigateProfile,
  onNavigateSignIn,
  onSignedOut,
  onAccountDeleted,
  onBack,
}: SettingsScreenProps): ReactElement {
  const { t, i18n } = useTranslation(['settings', 'auth', 'profile', 'common', 'errors']);
  const { colors, radii, spacing, typography, resolvedMode, highContrast } = useTheme();
  const layout = useResponsiveLayout();
  const locale = resolveUiLocale(i18n.language);

  const {
    mode,
    darkSurface,
    lightSurface,
    accent,
    highContrast: highContrastPref,
    reduceMotion,
    largeTextScale,
    setMode,
    setDarkSurface,
    setLightSurface,
    setAccent,
    setHighContrast,
    setReduceMotion,
    setLargeTextScale,
  } = useThemePreferences();

  const {
    uiLanguage,
    contentLanguage,
    discoveryRegion,
    setContentLanguage,
    setDiscoveryRegion,
  } = useLanguagePreferences();

  const { isAuthenticated, email, activeScopeId, signOut, setSafeMode } = useAuth();
  const guestShowAdultContent = useAgePolicyStore((state) => state.guestShowAdultContent);
  const accountSafeMode = useAgePolicyStore((state) => state.accountSafeMode);
  const accountSafeModeLocked = useAgePolicyStore((state) => state.accountSafeModeLocked);
  const requiresBirthDate = useAgePolicyStore((state) => state.requiresBirthDate);
  const setGuestShowAdultContent = useAgePolicyStore((state) => state.setGuestShowAdultContent);
  const { summary: { pendingCount: pendingOutboxCount } } =
    useLibraryOutboxSummary(activeScopeId);

  const {
    exportStatus,
    exportData,
    exportError,
    deletionStatus,
    deletionError,
    deletionStatusToken,
    startExport,
    deleteAccount,
    checkDeletionStatus,
  } = useAccountData();

  const [betaTelemetryEnabled, setBetaTelemetryEnabled] = useState<boolean>(() =>
    isBetaTelemetryOptedIn(),
  );
  const [updatingAdultFilter, setUpdatingAdultFilter] = useState(false);
  const [adultFilterError, setAdultFilterError] = useState<AppError | null>(null);
  const [exportSharePending, setExportSharePending] = useState(false);
  const [exportShareError, setExportShareError] = useState<string | null>(null);

  const [accountDataSheetOpen, setAccountDataSheetOpen] = useState(false);
  const [csvImportSheetOpen, setCsvImportSheetOpen] = useState(false);
  const [signOutDialogOpen, setSignOutDialogOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteConfirmedFlag, setDeleteConfirmedFlag] = useState(false);
  const [deleteConfirmationText, setDeleteConfirmationText] = useState('');

  const [copiedTokenFeedback, setCopiedTokenFeedback] = useState(false);
  const copyTokenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [statusTokenInput, setStatusTokenInput] = useState('');
  const [checkingDeletionStatus, setCheckingDeletionStatus] = useState(false);
  const [deletionStatusResult, setDeletionStatusResult] =
    useState<AccountDeletionStatusResult | null>(null);
  const [deletionStatusLookupError, setDeletionStatusLookupError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (copyTokenTimerRef.current !== null) {
        clearTimeout(copyTokenTimerRef.current);
        copyTokenTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (deletionStatusToken !== null && deletionStatusToken.length > 0) {
      setStatusTokenInput(deletionStatusToken);
    }
  }, [deletionStatusToken]);

  const translateAppError = (error: AppError): string => {
    if (error.messageKey === 'settings:data.exportExpired') {
      return t('settings:data.exportExpired');
    }
    if (error.messageKey === 'settings:data.exportFailed') {
      return t('settings:data.exportFailed');
    }
    if (error.messageKey === 'errors:accountDeleted') {
      return t('errors:accountDeleted');
    }
    const descriptor = resolveAppErrorTranslation(error);
    if (descriptor.key === 'rateLimitedWithRetry' && descriptor.seconds !== undefined) {
      return t('errors:rateLimitedWithRetry', { seconds: descriptor.seconds });
    }
    return t(`errors:${descriptor.key}`);
  };

  const uiLanguageOptions = useMemo<readonly SelectOption<UiLanguage>[]>(
    () => [
      { value: 'tr', label: t('settings:language.uiLanguages.tr') },
      { value: 'en', label: t('settings:language.uiLanguages.en') },
    ],
    [t],
  );

  const contentLanguageOptions = useMemo<readonly SelectOption<ContentLanguage>[]>(
    () => [
      { value: 'tr', label: t('settings:language.contentLanguages.tr') },
      { value: 'en', label: t('settings:language.contentLanguages.en') },
      { value: 'original', label: t('settings:language.contentLanguages.original') },
    ],
    [t],
  );

  const regionOptions = useMemo<readonly SelectOption<DiscoveryRegion>[]>(
    () => [
      { value: 'TR', label: t('settings:language.regions.TR') },
      { value: 'US', label: t('settings:language.regions.US') },
      { value: 'JP', label: t('settings:language.regions.JP') },
      { value: 'KR', label: t('settings:language.regions.KR') },
      { value: 'GB', label: t('settings:language.regions.GB') },
    ],
    [t],
  );

  const themeModeOptions = useMemo<readonly SelectOption<ThemeMode>[]>(
    () => [
      { value: 'dark', label: t('settings:appearance.modes.dark') },
      { value: 'light', label: t('settings:appearance.modes.light') },
      { value: 'system', label: t('settings:appearance.modes.system') },
    ],
    [t],
  );

  const darkSurfaceOptions = useMemo<readonly SelectOption<DarkSurface>[]>(
    () => [
      { value: 'black', label: t('settings:appearance.surfaces.black') },
      { value: 'graphite', label: t('settings:appearance.surfaces.graphite') },
    ],
    [t],
  );

  const lightSurfaceOptions = useMemo<readonly SelectOption<LightSurface>[]>(
    () => [
      { value: 'cloud', label: t('settings:appearance.surfaces.cloud') },
      { value: 'light', label: t('settings:appearance.surfaces.light') },
    ],
    [t],
  );

  const reduceMotionOptions = useMemo<readonly SelectOption<ReduceMotionPreference>[]>(
    () => [
      { value: 'system', label: t('settings:accessibility.reduceMotionOptions.system') },
      { value: 'on', label: t('settings:accessibility.reduceMotionOptions.on') },
      { value: 'off', label: t('settings:accessibility.reduceMotionOptions.off') },
    ],
    [t],
  );

  const textScaleOptions = useMemo<readonly SelectOption<LargeTextScale>[]>(
    () => [
      { value: 'default', label: t('settings:accessibility.textScaleOptions.default') },
      { value: 'large', label: t('settings:accessibility.textScaleOptions.large') },
      { value: 'extraLarge', label: t('settings:accessibility.textScaleOptions.extraLarge') },
    ],
    [t],
  );

  const handleConfirmSignOut = async (): Promise<void> => {
    setSigningOut(true);
    try {
      await signOut();
      setSignOutDialogOpen(false);
      if (onSignedOut !== undefined) {
        onSignedOut();
      }
    } finally {
      setSigningOut(false);
    }
  };

  const canConfirmDeletion = isAccountDeletionConfirmed({
    confirmed: deleteConfirmedFlag,
    confirmationText: deleteConfirmationText,
  });

  const handleConfirmDeletion = async (): Promise<void> => {
    const result = await deleteAccount({
      confirmed: deleteConfirmedFlag,
      confirmationText: deleteConfirmationText,
    });
    if (result.ok) {
      setDeleteDialogOpen(false);
      setDeleteConfirmedFlag(false);
      setDeleteConfirmationText('');
      const hasToken =
        typeof result.statusToken === 'string' && result.statusToken.trim().length > 0;
      if (!hasToken && onAccountDeleted !== undefined) {
        onAccountDeleted();
      }
    }
  };

  const handleShareExport = async (): Promise<void> => {
    if (exportData === null) {
      return;
    }
    setExportSharePending(true);
    setExportShareError(null);
    try {
      await deliverExportJson(exportData);
    } catch (error) {
      if (error instanceof AccountDataRemoteError) {
        setExportShareError(translateAppError(error.appError));
      } else {
        setExportShareError(t('settings:data.exportFailed'));
      }
    } finally {
      setExportSharePending(false);
    }
  };

  const handleCopyDeletionToken = async (): Promise<void> => {
    if (deletionStatusToken === null || deletionStatusToken.length === 0) {
      return;
    }
    await Clipboard.setStringAsync(deletionStatusToken);
    setCopiedTokenFeedback(true);
    if (copyTokenTimerRef.current !== null) {
      clearTimeout(copyTokenTimerRef.current);
    }
    copyTokenTimerRef.current = setTimeout(() => {
      setCopiedTokenFeedback(false);
      copyTokenTimerRef.current = null;
    }, 2000);
  };

  const handleCheckDeletionStatus = async (): Promise<void> => {
    const trimmed = statusTokenInput.trim();
    if (trimmed.length === 0) {
      setDeletionStatusLookupError(t('errors:validation'));
      setDeletionStatusResult(null);
      return;
    }
    setCheckingDeletionStatus(true);
    setDeletionStatusLookupError(null);
    setDeletionStatusResult(null);
    try {
      const lookup = await checkDeletionStatus(trimmed);
      if (lookup === null) {
        setDeletionStatusLookupError(t('errors:network'));
        return;
      }
      setDeletionStatusResult(lookup);
    } catch (error) {
      if (error instanceof AccountDataRemoteError) {
        setDeletionStatusLookupError(translateAppError(error.appError));
      } else {
        setDeletionStatusLookupError(t('errors:network'));
      }
    } finally {
      setCheckingDeletionStatus(false);
    }
  };

  const handleAdultFilterChange = (showAdult: boolean): void => {
    setAdultFilterError(null);
    if (!isAuthenticated) {
      setGuestShowAdultContent(showAdult);
      return;
    }
    if (accountSafeModeLocked || requiresBirthDate) {
      return;
    }
    setUpdatingAdultFilter(true);
    void setSafeMode(!showAdult)
      .then((result) => {
        if (!result.ok) {
          setAdultFilterError(result.error);
        }
      })
      .finally(() => {
        setUpdatingAdultFilter(false);
      });
  };

  const adultFilterValue = !isAuthenticated
    ? guestShowAdultContent
    : accountSafeModeLocked || requiresBirthDate
      ? false
      : !accountSafeMode;

  const adultFilterDisabled =
    isAuthenticated && (accountSafeModeLocked || requiresBirthDate || updatingAdultFilter);

  const adultFilterHint = !isAuthenticated
    ? t('settings:privacy.adultFilterGuestHint')
    : requiresBirthDate
      ? t('settings:privacy.birthDateMissingHint')
      : accountSafeModeLocked
        ? t('settings:privacy.adultFilterLockedHint')
        : t('settings:privacy.adultFilterAdultHint');

  const adultFilterBadgeLabel =
    isAuthenticated && accountSafeModeLocked
      ? t('settings:privacy.adultFilterBadgeLocked')
      : adultFilterValue
        ? t('settings:privacy.adultFilterBadgeVisible')
        : t('settings:privacy.adultFilterBadgeHidden');

  const adultFilterBadgeTone =
    isAuthenticated && accountSafeModeLocked
      ? 'warning'
      : adultFilterValue
        ? 'warning'
        : 'neutral';

  const groupedPanelStyle = {
    backgroundColor: colors.surfaceRaised,
    borderColor: highContrast ? colors.border : colors.borderSubtle,
    borderWidth: highContrast ? 2 : 1,
    borderRadius: 15,
    paddingHorizontal: 13,
  };

  const sheetCardStyle = {
    backgroundColor: colors.surfaceRaised,
    borderColor: highContrast ? colors.border : colors.borderSubtle,
    borderWidth: highContrast ? 2 : 1,
    borderRadius: 15,
    padding: 13,
    gap: 10,
  };

  const dividerStyle = {
    height: 1,
    backgroundColor: colors.borderSubtle,
  };

  const resolvedExportError =
    exportStatus === 'error' && exportError !== null
      ? exportError.messageKey.toLowerCase().includes('expired')
        ? t('settings:data.exportExpired')
        : `${t('settings:data.exportFailed')} ${translateAppError(exportError)}`
      : null;

  const exportServerBadgeLabel =
    exportStatus === 'pending'
      ? t('settings:accountDataSheet.exportStatus.pending')
      : exportStatus === 'ready'
        ? t('settings:accountDataSheet.exportStatus.ready')
        : exportStatus === 'error'
          ? exportError !== null && exportError.messageKey.toLowerCase().includes('expired')
            ? t('settings:accountDataSheet.exportStatus.expired')
            : t('settings:accountDataSheet.exportStatus.failed')
          : null;

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('settings:backLabel')}
        showBack
        {...(onBack !== undefined ? { onBack } : {})}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            width: '100%',
            maxWidth: layout.maxContentWidth,
            alignSelf: 'center',
            paddingHorizontal: layout.horizontalInset,
            paddingTop: spacing.xs,
            paddingBottom: spacing.xxl,
            gap: spacing.lg,
          },
        ]}
      >
        <Text
          accessibilityRole="header"
          style={{
            color: colors.text,
            fontSize: typography.headline.fontSize,
            lineHeight: typography.headline.lineHeight,
            fontWeight: '700',
            letterSpacing: -1.4,
          }}
        >
          {t('settings:title')}
        </Text>

        <View style={{ gap: 11 }}>
          <SectionHeader title={t('settings:sections.appearance')} />
          <View style={groupedPanelStyle}>
            <Select
              variant="row"
              iconName="contrast-outline"
              label={t('settings:appearance.themeRow')}
              value={mode}
              options={themeModeOptions}
              onChange={setMode}
              testID="settings-theme-mode"
            />
            <View style={dividerStyle} />
            {resolvedMode === 'dark' ? (
              <Select
                variant="row"
                iconName="color-palette-outline"
                label={t('settings:appearance.surfaceRow')}
                value={darkSurface}
                options={darkSurfaceOptions}
                onChange={setDarkSurface}
                testID="settings-dark-surface"
              />
            ) : (
              <Select
                variant="row"
                iconName="color-palette-outline"
                label={t('settings:appearance.surfaceRow')}
                value={lightSurface}
                options={lightSurfaceOptions}
                onChange={setLightSurface}
                testID="settings-light-surface"
              />
            )}
            <View style={dividerStyle} />
            <View style={styles.accentRow} testID="settings-accent">
              <Ionicons name="color-palette-outline" size={18} color={colors.accentText} />
              <Text
                style={{
                  flex: 1,
                  minWidth: '50%',
                  color: colors.text,
                  fontSize: typography.caption.fontSize,
                  lineHeight: typography.caption.lineHeight,
                }}
              >
                {t('settings:appearance.accentRow')}
              </Text>
              <View style={styles.swatchGroup} accessibilityRole="radiogroup">
                {ACCENT_OPTIONS.map((accentOption) => {
                  const selected = accent === accentOption;
                  const swatchTheme = resolveTheme({
                    mode: resolvedMode,
                    systemColorScheme: resolvedMode,
                    darkSurface,
                    lightSurface,
                    accent: accentOption,
                    highContrast,
                    largeTextScale: 'default',
                  });
                  return (
                    <Pressable
                      key={accentOption}
                      onPress={() => setAccent(accentOption)}
                      accessibilityRole="radio"
                      accessibilityLabel={t(`settings:appearance.accents.${accentOption}`)}
                      accessibilityState={{ selected }}
                      testID={`settings-accent-${accentOption}`}
                      style={[
                        styles.swatchOuter,
                        {
                          borderColor: selected ? colors.text : 'transparent',
                          borderWidth: selected ? 1.5 : 0,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.swatchInner,
                          { backgroundColor: swatchTheme.colors.accent },
                        ]}
                      >
                        {selected ? (
                          <Ionicons
                            name="checkmark"
                            size={14}
                            color={swatchTheme.colors.onAccent}
                          />
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
        </View>

        <View style={{ gap: 11 }}>
          <SectionHeader title={t('settings:sections.languageAndRegion')} />
          <View style={groupedPanelStyle}>
            <Select
              variant="row"
              iconName="globe-outline"
              label={t('settings:language.uiRow')}
              value={uiLanguage}
              options={uiLanguageOptions}
              onChange={(next) => {
                void changeUiLanguage(next);
              }}
              testID="settings-ui-language"
            />
            <View style={dividerStyle} />
            <Select
              variant="row"
              iconName="language-outline"
              label={t('settings:language.titleLanguageRow')}
              value={contentLanguage}
              options={contentLanguageOptions}
              onChange={setContentLanguage}
              testID="settings-content-language"
            />
            <View style={dividerStyle} />
            <Select
              variant="row"
              iconName="location-outline"
              label={t('settings:language.regionRow')}
              value={discoveryRegion}
              options={regionOptions}
              onChange={setDiscoveryRegion}
              testID="settings-discovery-region"
            />
          </View>
        </View>

        <View style={{ gap: 11 }}>
          <SectionHeader title={t('settings:sections.accessibility')} />
          <View style={groupedPanelStyle}>
            <View style={styles.switchRow}>
              <Ionicons name="eye-outline" size={18} color={colors.accentText} />
              <Switch
                label={t('settings:accessibility.highContrastRow')}
                value={highContrastPref}
                onValueChange={setHighContrast}
                testID="settings-high-contrast"
                style={styles.flexSwitch}
              />
            </View>
            <View style={dividerStyle} />
            <Select
              variant="row"
              iconName="sparkles-outline"
              label={t('settings:accessibility.reduceMotionRow')}
              value={reduceMotion}
              options={reduceMotionOptions}
              onChange={setReduceMotion}
              testID="settings-reduce-motion"
            />
            <View style={dividerStyle} />
            <Select
              variant="row"
              iconName="text-outline"
              label={t('settings:accessibility.textSizeRow')}
              value={largeTextScale}
              options={textScaleOptions}
              onChange={setLargeTextScale}
              testID="settings-text-scale"
            />
          </View>
        </View>

        <View style={{ gap: 11 }}>
          <SectionHeader title={t('settings:sections.privacyAndData')} />
          <View style={{ gap: 10 }}>
            <View
              style={[
                groupedPanelStyle,
                { paddingVertical: 11, gap: 8 },
              ]}
              testID="settings-adult-content-card"
            >
              <View style={styles.switchRow}>
                <Ionicons name="shield-checkmark-outline" size={18} color={colors.accentText} />
                <Switch
                  label={t('settings:privacy.adultFilterTitle')}
                  description={adultFilterHint}
                  value={adultFilterValue}
                  disabled={adultFilterDisabled}
                  onValueChange={handleAdultFilterChange}
                  testID="settings-adult-content-switch"
                  style={styles.flexSwitch}
                />
              </View>
              <View style={styles.adultFilterBadgeRow}>
                <Badge
                  label={adultFilterBadgeLabel}
                  tone={adultFilterBadgeTone}
                  testID="settings-adult-content-badge"
                />
              </View>
              {adultFilterError !== null ? (
                <ErrorBanner
                  message={translateAppError(adultFilterError)}
                  tone="danger"
                  onDismiss={() => setAdultFilterError(null)}
                  testID="settings-adult-content-error"
                />
              ) : null}
            </View>

            {onNavigateProfile !== undefined ? (
              <ActionCard
                iconName="eye-outline"
                title={t('settings:privacy.visibilityTitle')}
                description={t('settings:privacy.visibilitySubtitle')}
                onPress={onNavigateProfile}
                testID="settings-privacy-shortcut"
              />
            ) : null}

            <ActionCard
              iconName="download-outline"
              title={t('settings:data.exportTitle')}
              description={t('settings:privacy.exportSubtitle')}
              onPress={() => setAccountDataSheetOpen(true)}
              testID="settings-open-export-sheet"
            />

            <ActionCard
              iconName="document-text-outline"
              title={t('settings:csv.title')}
              description={t('settings:csv.description')}
              onPress={() => setCsvImportSheetOpen(true)}
              testID="settings-open-csv-import"
            />

            <ActionCard
              iconName="person-remove-outline"
              title={t('settings:data.deleteAccountTitle')}
              description={t('settings:privacy.deleteSubtitle')}
              onPress={() => setAccountDataSheetOpen(true)}
              testID="settings-open-delete-sheet"
            />
          </View>
        </View>

        <View style={{ gap: 11 }}>
          <SectionHeader title={t('settings:sections.account')} />
          {isAuthenticated ? (
            <ActionCard
              iconName="log-out-outline"
              title={t('auth:signOut.title')}
              {...(email !== null ? { description: email } : {})}
              rightSlot={
                pendingOutboxCount > 0 ? (
                  <Badge label={t('common:states.pendingSync')} tone="warning" />
                ) : undefined
              }
              onPress={() => setSignOutDialogOpen(true)}
              testID="settings-sign-out-button"
            />
          ) : onNavigateSignIn !== undefined ? (
            <ActionCard
              iconName="log-in-outline"
              title={t('profile:guest.cta')}
              onPress={onNavigateSignIn}
              testID="settings-sign-in-button"
            />
          ) : null}
        </View>

        <View style={{ gap: 11 }}>
          <SectionHeader title={t('settings:creditsSection')} />
          <CreditsSection />
        </View>
      </ScrollView>

      <Sheet
        visible={accountDataSheetOpen}
        title={t('settings:accountDataSheet.title')}
        onClose={() => setAccountDataSheetOpen(false)}
        testID="settings-account-data-sheet"
        footer={
          <Button
            label={t('common:actions.close')}
            onPress={() => setAccountDataSheetOpen(false)}
            variant="secondary"
            fullWidth
          />
        }
      >
        <View style={sheetCardStyle}>
          <View style={styles.sheetCardHeader}>
            <Ionicons name="download-outline" size={18} color={colors.accentText} />
            <Text
              style={{
                flex: 1,
                color: colors.text,
                fontSize: typography.caption.fontSize + 1,
                fontWeight: '700',
              }}
            >
              {t('settings:data.exportTitle')}
            </Text>
            {exportServerBadgeLabel !== null ? (
              <Badge
                label={exportServerBadgeLabel}
                tone={
                  exportStatus === 'ready'
                    ? 'success'
                    : exportStatus === 'error'
                      ? 'danger'
                      : 'warning'
                }
                testID="settings-export-status-badge"
              />
            ) : (
              <Badge label={t('settings:accountDataSheet.jsonBadge')} tone="neutral" />
            )}
          </View>
          <View style={dividerStyle} />
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.caption.fontSize,
              lineHeight: typography.caption.lineHeight,
            }}
          >
            {t('settings:data.exportDescription')}
          </Text>

          {pendingOutboxCount > 0 ? (
            <ErrorBanner
              message={t('settings:data.exportPendingOutboxNotice', {
                count: pendingOutboxCount,
              })}
              tone="warning"
              testID="settings-export-pending-outbox"
            />
          ) : null}

          {exportStatus === 'pending' ? (
            <ErrorBanner message={t('settings:data.exportPending')} tone="info" />
          ) : null}

          {exportStatus === 'ready' && exportData !== null ? (
            <ErrorBanner
              message={`${t('settings:data.exportReady')} (${t('common:units.item', { count: exportData.entries.length })})`}
              tone="info"
              testID="settings-export-ready"
            />
          ) : null}

          {resolvedExportError !== null ? (
            <ErrorBanner
              message={resolvedExportError}
              tone="danger"
              testID="settings-export-error"
            />
          ) : null}

          {exportShareError !== null ? (
            <ErrorBanner message={exportShareError} tone="danger" />
          ) : null}

          <View style={styles.sheetButtonRow}>
            <Button
              label={t('settings:accountDataSheet.startExport')}
              onPress={() => {
                setExportShareError(null);
                void startExport();
              }}
              loading={exportStatus === 'pending'}
              variant="secondary"
              size="sm"
              leftSlot={<Ionicons name="download-outline" size={17} color={colors.text} />}
              testID="settings-export-button"
            />
            {exportStatus === 'ready' && exportData !== null ? (
              <Button
                label={t('settings:data.exportShareAction')}
                onPress={() => {
                  void handleShareExport();
                }}
                loading={exportSharePending}
                variant="outline"
                size="sm"
                testID="settings-export-share-button"
              />
            ) : null}
          </View>
        </View>

        <View
          style={[
            sheetCardStyle,
            { paddingVertical: 6 },
          ]}
        >
          <Switch
            label={t('settings:privacy.betaTelemetryLabel')}
            description={t('settings:privacy.betaTelemetryHint')}
            value={betaTelemetryEnabled}
            onValueChange={(next) => {
              setBetaTelemetryOptIn(next);
              setBetaTelemetryEnabled(next);
            }}
            testID="settings-beta-telemetry"
          />
        </View>

        <View style={sheetCardStyle}>
          <View style={styles.sheetCardHeader}>
            <Ionicons name="trash-outline" size={18} color={colors.accentText} />
            <Text
              style={{
                flex: 1,
                color: colors.text,
                fontSize: typography.caption.fontSize + 1,
                fontWeight: '700',
              }}
            >
              {t('settings:data.deleteAccountTitle')}
            </Text>
          </View>
          <View style={dividerStyle} />
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.caption.fontSize,
              lineHeight: typography.caption.lineHeight,
            }}
          >
            {t('settings:data.deleteAccountDescription')}
          </Text>

          {deletionError !== null ? (
            <ErrorBanner
              message={translateAppError(deletionError)}
              tone="danger"
              testID="settings-deletion-error"
            />
          ) : null}

          {isAuthenticated ? (
            <View style={styles.sheetButtonRow}>
              <Button
                label={t('settings:accountDataSheet.deleteAction')}
                onPress={() => setDeleteDialogOpen(true)}
                variant="danger"
                size="sm"
                leftSlot={
                  <Ionicons
                    name="trash-outline"
                    size={17}
                    color={highContrast ? colors.danger : colors.accentText}
                  />
                }
                testID="settings-delete-account-button"
              />
            </View>
          ) : null}

          {deletionStatus === 'completed' ? (
            <View style={{ gap: spacing.xs }} testID="settings-deletion-completed">
              <ErrorBanner message={t('settings:data.deletePending')} tone="warning" />

              {deletionStatusToken !== null && deletionStatusToken.length > 0 ? (
                <View
                  style={[
                    styles.tokenCard,
                    {
                      backgroundColor: colors.surfaceOverlay,
                      borderColor: colors.borderSubtle,
                      borderWidth: 1,
                      borderRadius: radii.md,
                      padding: spacing.sm,
                      gap: spacing.xs,
                    },
                  ]}
                  testID="settings-deletion-token-card"
                >
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                  >
                    {t('settings:data.deletionStatusTokenLabel')}
                  </Text>
                  <Text
                    selectable
                    style={{
                      color: colors.text,
                      fontSize: typography.bodyStrong.fontSize,
                      fontWeight: typography.bodyStrong.fontWeight,
                    }}
                    testID="settings-deletion-status-token"
                  >
                    {deletionStatusToken}
                  </Text>
                  <View style={[styles.tokenActions, { gap: spacing.xs }]}>
                    <Button
                      label={
                        copiedTokenFeedback
                          ? t('common:actions.copied')
                          : t('common:actions.copyLink')
                      }
                      onPress={() => {
                        void handleCopyDeletionToken();
                      }}
                      variant="outline"
                      size="sm"
                      testID="settings-copy-deletion-token"
                    />
                    {onAccountDeleted !== undefined ? (
                      <Button
                        label={t('common:actions.done')}
                        onPress={onAccountDeleted}
                        size="sm"
                        testID="settings-deletion-done-button"
                      />
                    ) : null}
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}

          <View style={dividerStyle} />

          <TextInput
            label={t('settings:data.deletionCheckStatusTitle')}
            value={statusTokenInput}
            onChangeText={setStatusTokenInput}
            placeholder={t('settings:data.deletionCheckStatusPlaceholder')}
            autoCapitalize="none"
            autoCorrect={false}
            testID="settings-deletion-status-input"
          />

          <Button
            label={t('settings:data.deletionCheckStatusAction')}
            onPress={() => {
              void handleCheckDeletionStatus();
            }}
            loading={checkingDeletionStatus}
            variant="outline"
            size="sm"
            fullWidth
            testID="settings-deletion-status-button"
          />

          {deletionStatusLookupError !== null ? (
            <ErrorBanner
              message={deletionStatusLookupError}
              tone="danger"
              testID="settings-deletion-status-error"
            />
          ) : null}

          {deletionStatusResult !== null ? (
            deletionStatusResult.found ? (
              <ErrorBanner
                message={`${deletionStatusResult.status} · ${formatLocalizedDate(deletionStatusResult.requestedAt, locale)}${deletionStatusResult.completedAt !== null ? ` → ${formatLocalizedDate(deletionStatusResult.completedAt, locale)}` : ''}`}
                tone="info"
                testID="settings-deletion-status-result"
              />
            ) : (
              <ErrorBanner
                message={t('errors:notFound')}
                tone="warning"
                testID="settings-deletion-status-not-found"
              />
            )
          ) : null}

          <Text
            selectable
            style={{
              color: colors.muted,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
            }}
            testID="settings-deletion-web-hint"
          >
            {t('settings:data.deletionWebPathHint', { url: appConfig.accountDeletionUrl })}
          </Text>
        </View>
      </Sheet>

      <CsvImportSheet
        key={activeScopeId}
        visible={csvImportSheetOpen}
        scopeId={activeScopeId}
        onClose={() => setCsvImportSheetOpen(false)}
      />

      <Dialog
        visible={signOutDialogOpen}
        title={t('auth:signOut.title')}
        description={t('auth:signOut.confirmBody')}
        onClose={() => setSignOutDialogOpen(false)}
        primaryAction={{
          label: t('auth:signOut.confirmAction'),
          onPress: () => {
            void handleConfirmSignOut();
          },
          destructive: true,
          loading: signingOut,
        }}
        secondaryAction={{
          label: t('common:actions.cancel'),
          onPress: () => setSignOutDialogOpen(false),
        }}
        testID="settings-sign-out-dialog"
      >
        {pendingOutboxCount > 0 ? (
          <ErrorBanner
            message={t('auth:signOut.pendingWarning', { count: pendingOutboxCount })}
            tone="warning"
          />
        ) : null}
      </Dialog>

      <Dialog
        visible={deleteDialogOpen}
        title={t('settings:data.deleteConfirmTitle')}
        description={t('settings:data.deleteConfirmBody')}
        onClose={() => setDeleteDialogOpen(false)}
        primaryAction={{
          label: t('settings:data.deleteAccountAction'),
          onPress: () => {
            void handleConfirmDeletion();
          },
          destructive: true,
          loading: deletionStatus === 'pending',
          disabled: !canConfirmDeletion,
        }}
        secondaryAction={{
          label: t('common:actions.cancel'),
          onPress: () => setDeleteDialogOpen(false),
        }}
        testID="settings-delete-account-dialog"
      >
        <View style={{ gap: spacing.sm }}>
          <Switch
            label={t('common:actions.confirm')}
            value={deleteConfirmedFlag}
            onValueChange={setDeleteConfirmedFlag}
            testID="settings-delete-confirm-switch"
          />
          <TextInput
            label={ACCOUNT_DELETION_CONFIRMATION_WORD}
            value={deleteConfirmationText}
            onChangeText={setDeleteConfirmationText}
            placeholder={ACCOUNT_DELETION_CONFIRMATION_WORD}
            autoCapitalize="characters"
            autoCorrect={false}
            testID="settings-delete-confirm-input"
          />
        </View>
      </Dialog>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  accentRow: {
    minHeight: 45,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  swatchGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginLeft: 'auto',
    gap: 7,
  },
  swatchOuter: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchInner: {
    width: 24,
    height: 24,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  adultFilterBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 26,
  },
  flexSwitch: {
    flex: 1,
  },
  sheetCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sheetButtonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tokenCard: {
    width: '100%',
  },
  tokenActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
});
