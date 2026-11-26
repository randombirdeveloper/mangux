import { useMemo, useState, type ReactElement } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import {
  Badge,
  Button,
  Dialog,
  ErrorBanner,
  Select,
  Switch,
  TextInput,
  type SelectOption,
} from '@/components/ui';
import { useAuth } from '@/features/auth';
import { useLibrary } from '@/features/library';
import {
  changeUiLanguage,
  useLanguagePreferences,
  type ContentLanguage,
  type DiscoveryRegion,
} from '@/i18n';
import {
  useTheme,
  useThemePreferences,
  type LargeTextScale,
  type ReduceMotionPreference,
} from '@/theme';
import type {
  AccentColor,
  DarkSurface,
  LightSurface,
  ThemeMode,
  UiLanguage,
} from '@/types';

import { CreditsSection } from './credits-section';
import {
  ACCOUNT_DELETION_CONFIRMATION_WORD,
  isAccountDeletionConfirmed,
  useAccountData,
} from './use-account-data';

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
  const { t } = useTranslation(['settings', 'auth', 'profile', 'common', 'errors']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();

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

  const { isAuthenticated, email, activeScopeId, signOut } = useAuth();
  const { pendingOutboxCount } = useLibrary(activeScopeId);

  const {
    exportStatus,
    exportData,
    exportError,
    deletionStatus,
    deletionError,
    startExport,
    deleteAccount,
  } = useAccountData();

  const [signOutDialogOpen, setSignOutDialogOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteConfirmedFlag, setDeleteConfirmedFlag] = useState(false);
  const [deleteConfirmationText, setDeleteConfirmationText] = useState('');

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

  const accentOptions = useMemo<readonly SelectOption<AccentColor>[]>(
    () => [
      { value: 'red', label: t('settings:appearance.accents.red') },
      { value: 'blue', label: t('settings:appearance.accents.blue') },
      { value: 'cyan', label: t('settings:appearance.accents.cyan') },
      { value: 'orange', label: t('settings:appearance.accents.orange') },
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
      if (onAccountDeleted !== undefined) {
        onAccountDeleted();
      }
    }
  };

  const sectionCardStyle = {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
    borderWidth: highContrast ? 2 : 1,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.md,
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('settings:title')}
        showBack
        {...(onBack !== undefined ? { onBack } : {})}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { padding: spacing.md, gap: spacing.lg },
        ]}
      >
        <View style={{ gap: spacing.xs }}>
          <Text
            accessibilityRole="header"
            style={{
              color: colors.text,
              fontSize: typography.subtitle.fontSize,
              fontWeight: typography.subtitle.fontWeight,
            }}
          >
            {t('settings:sections.languageAndRegion')}
          </Text>
          <View style={sectionCardStyle}>
            <Select
              label={t('settings:language.uiLanguageLabel')}
              value={uiLanguage}
              options={uiLanguageOptions}
              onChange={(next) => {
                void changeUiLanguage(next);
              }}
              testID="settings-ui-language"
            />
            <Select
              label={t('settings:language.contentLanguageLabel')}
              value={contentLanguage}
              options={contentLanguageOptions}
              onChange={setContentLanguage}
              testID="settings-content-language"
            />
            <Select
              label={t('settings:language.discoveryRegionLabel')}
              value={discoveryRegion}
              options={regionOptions}
              onChange={setDiscoveryRegion}
              testID="settings-discovery-region"
            />
          </View>
        </View>

        <View style={{ gap: spacing.xs }}>
          <Text
            accessibilityRole="header"
            style={{
              color: colors.text,
              fontSize: typography.subtitle.fontSize,
              fontWeight: typography.subtitle.fontWeight,
            }}
          >
            {t('settings:sections.appearance')}
          </Text>
          <View style={sectionCardStyle}>
            <Select
              label={t('settings:appearance.modeLabel')}
              value={mode}
              options={themeModeOptions}
              onChange={setMode}
              testID="settings-theme-mode"
            />
            <Select
              label={t('settings:appearance.darkSurfaceLabel')}
              value={darkSurface}
              options={darkSurfaceOptions}
              onChange={setDarkSurface}
              testID="settings-dark-surface"
            />
            <Select
              label={t('settings:appearance.lightSurfaceLabel')}
              value={lightSurface}
              options={lightSurfaceOptions}
              onChange={setLightSurface}
              testID="settings-light-surface"
            />
            <Select
              label={t('settings:appearance.accentLabel')}
              value={accent}
              options={accentOptions}
              onChange={setAccent}
              testID="settings-accent"
            />
          </View>
        </View>

        <View style={{ gap: spacing.xs }}>
          <Text
            accessibilityRole="header"
            style={{
              color: colors.text,
              fontSize: typography.subtitle.fontSize,
              fontWeight: typography.subtitle.fontWeight,
            }}
          >
            {t('settings:sections.accessibility')}
          </Text>
          <View style={sectionCardStyle}>
            <Switch
              label={t('settings:accessibility.highContrastLabel')}
              description={t('settings:accessibility.highContrastHint')}
              value={highContrastPref}
              onValueChange={setHighContrast}
              testID="settings-high-contrast"
            />
            <Select
              label={t('settings:accessibility.reduceMotionLabel')}
              value={reduceMotion}
              options={reduceMotionOptions}
              onChange={setReduceMotion}
              testID="settings-reduce-motion"
            />
            <Select
              label={t('settings:accessibility.textScaleLabel')}
              value={largeTextScale}
              options={textScaleOptions}
              onChange={setLargeTextScale}
              testID="settings-text-scale"
            />
          </View>
        </View>

        <View style={{ gap: spacing.xs }}>
          <Text
            accessibilityRole="header"
            style={{
              color: colors.text,
              fontSize: typography.subtitle.fontSize,
              fontWeight: typography.subtitle.fontWeight,
            }}
          >
            {t('settings:sections.privacyAndData')}
          </Text>
          <View style={sectionCardStyle}>
            {onNavigateProfile !== undefined ? (
              <Button
                label={t('profile:visibility.title')}
                onPress={onNavigateProfile}
                variant="outline"
                fullWidth
                testID="settings-privacy-shortcut"
              />
            ) : null}

            <View style={{ gap: spacing.xs }}>
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.bodyStrong.fontSize,
                  fontWeight: typography.bodyStrong.fontWeight,
                }}
              >
                {t('settings:data.exportTitle')}
              </Text>
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.caption.fontSize,
                  lineHeight: typography.caption.lineHeight,
                }}
              >
                {t('settings:data.exportDescription')}
              </Text>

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

              {exportStatus === 'error' && exportError !== null ? (
                <ErrorBanner message={t('errors:storage')} tone="danger" />
              ) : null}

              <Button
                label={t('settings:data.exportAction')}
                onPress={() => {
                  void startExport();
                }}
                loading={exportStatus === 'pending'}
                variant="secondary"
                fullWidth
                testID="settings-export-button"
              />
            </View>
          </View>
        </View>

        <View style={{ gap: spacing.xs }}>
          <Text
            accessibilityRole="header"
            style={{
              color: colors.text,
              fontSize: typography.subtitle.fontSize,
              fontWeight: typography.subtitle.fontWeight,
            }}
          >
            {t('settings:sections.account')}
          </Text>
          <View style={sectionCardStyle}>
            {isAuthenticated ? (
              <>
                <View style={styles.accountRow}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.bodyStrong.fontSize,
                      flex: 1,
                    }}
                    numberOfLines={1}
                  >
                    {email ?? activeScopeId}
                  </Text>
                  {pendingOutboxCount > 0 ? (
                    <Badge label={t('common:states.pendingSync')} tone="warning" />
                  ) : null}
                </View>

                <Button
                  label={t('auth:signOut.title')}
                  onPress={() => setSignOutDialogOpen(true)}
                  variant="outline"
                  fullWidth
                  testID="settings-sign-out-button"
                />

                <View style={{ gap: spacing.xs }}>
                  <Text
                    style={{
                      color: colors.danger,
                      fontSize: typography.bodyStrong.fontSize,
                      fontWeight: typography.bodyStrong.fontWeight,
                    }}
                  >
                    {t('settings:data.deleteAccountTitle')}
                  </Text>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.caption.fontSize,
                      lineHeight: typography.caption.lineHeight,
                    }}
                  >
                    {t('settings:data.deleteAccountDescription')}
                  </Text>

                  {deletionStatus === 'completed' ? (
                    <ErrorBanner message={t('settings:data.deletePending')} tone="warning" />
                  ) : null}

                  {deletionError !== null ? (
                    <ErrorBanner message={t('errors:storage')} tone="danger" />
                  ) : null}

                  <Button
                    label={t('settings:data.deleteAccountAction')}
                    onPress={() => setDeleteDialogOpen(true)}
                    variant="danger"
                    fullWidth
                    testID="settings-delete-account-button"
                  />
                </View>
              </>
            ) : (
              <View style={{ gap: spacing.sm }}>
                <Badge label={t('common:badges.guest')} tone="neutral" />
                {onNavigateSignIn !== undefined ? (
                  <Button
                    label={t('profile:guest.signInCta')}
                    onPress={onNavigateSignIn}
                    fullWidth
                    testID="settings-sign-in-button"
                  />
                ) : null}
              </View>
            )}
          </View>
        </View>

        <View style={{ gap: spacing.xs }}>
          <Text
            accessibilityRole="header"
            style={{
              color: colors.text,
              fontSize: typography.subtitle.fontSize,
              fontWeight: typography.subtitle.fontWeight,
            }}
          >
            {t('settings:sections.about')}
          </Text>
          <CreditsSection />
        </View>
      </ScrollView>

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
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
});
