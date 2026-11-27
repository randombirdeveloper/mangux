import { useTranslation } from 'react-i18next';
import type { ReactElement } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, ErrorBanner, Sheet, TextInput } from '@/components/ui';
import { useTheme } from '@/theme';
import { CSV_IMPORT_LIMITS } from './csv-import';
import { useCsvImport } from './use-csv-import';

export interface CsvImportSheetProps {
  readonly visible: boolean;
  readonly scopeId: string;
  readonly onClose: () => void;
}

export function CsvImportSheet({ visible, scopeId, onClose }: CsvImportSheetProps): ReactElement {
  const { t } = useTranslation(['settings', 'common']);
  const { colors, spacing, typography } = useTheme();
  const importer = useCsvImport(scopeId);
  const previewable = importer.csv.trim().length > 0 && !importer.isPreviewing && !importer.isImporting;
  const importable = importer.previewComplete && !importer.isImporting &&
    (importer.result === null || importer.result.failed > 0) &&
    importer.previewRows.some((row) => row.status === 'matched' || row.status === 'unmatched' || row.status === 'sourceFailed');

  return (
    <Sheet
      visible={visible}
      title={t('settings:csv.title')}
      onClose={() => {
        if (importer.isImporting) return;
        importer.cancelPreview();
        onClose();
      }}
      testID="settings-csv-import-sheet"
      footer={(
        <View style={[styles.actions, { gap: spacing.sm }]}>
          <Button
            label={t('settings:csv.preview')}
            onPress={() => void importer.preview()}
            disabled={!previewable}
            loading={importer.isPreviewing}
            variant="secondary"
            testID="settings-csv-preview"
          />
          <Button
            label={t('settings:csv.confirm')}
            onPress={() => void importer.confirmImport()}
            disabled={!importable}
            loading={importer.isImporting}
            testID="settings-csv-confirm"
          />
        </View>
      )}
    >
      <TextInput
        label={t('settings:csv.inputLabel')}
        value={importer.csv}
        onChangeText={importer.updateCsv}
        placeholder={t('settings:csv.placeholder')}
        hint={t('settings:csv.formatHint')}
        multiline
        numberOfLines={7}
        editable={!importer.isImporting}
        maxLength={CSV_IMPORT_LIMITS.inputCharacters + 1}
        autoCapitalize="none"
        autoCorrect={false}
        testID="settings-csv-input"
      />
      {importer.issues.length > 0 ? (
        <ErrorBanner
          tone="warning"
          message={t('settings:csv.invalidRows', { count: importer.issues.length })}
          testID="settings-csv-invalid-rows"
        />
      ) : null}
      {importer.limitReached ? (
        <ErrorBanner tone="warning" message={t('settings:csv.limitReached')} testID="settings-csv-limit" />
      ) : null}
      {importer.sourceUnavailable ? (
        <ErrorBanner tone="warning" message={t('settings:csv.sourceUnavailable')} />
      ) : null}
      {importer.previewRows.length > 0 ? (
        <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={{ gap: spacing.xs }}>
          {importer.previewRows.map(({ row, status }) => (
            <View key={`${row.rowNumber}:${row.title}`} style={[styles.row, { borderColor: colors.borderSubtle }]}>
              <Text style={{ color: colors.text, fontSize: typography.body.fontSize, flex: 1 }}>
                {row.title} · {t(`common:mediaKinds.${row.kind}`)}
              </Text>
              <Text style={{ color: status === 'matched' ? colors.success : colors.muted, fontSize: typography.caption.fontSize }}>
                {t(`settings:csv.status.${status}`)}
              </Text>
            </View>
          ))}
        </ScrollView>
      ) : null}
      {importer.result !== null ? (
        <ErrorBanner
          tone={importer.result.failed > 0 || importer.result.scopeChanged ? 'warning' : 'info'}
          message={importer.result.scopeChanged
            ? t('settings:csv.scopeChanged', {
                added: importer.result.added,
                skipped: importer.result.skipped,
                failed: importer.result.failed,
              })
            : t('settings:csv.result', {
                added: importer.result.added,
                skipped: importer.result.skipped,
                failed: importer.result.failed,
              })}
          testID="settings-csv-result"
        />
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', justifyContent: 'flex-end' },
  row: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8, flexDirection: 'row', gap: 8 },
});
