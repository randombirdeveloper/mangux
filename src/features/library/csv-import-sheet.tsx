import { useMemo, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  Badge,
  Button,
  Chip,
  ChipRow,
  ErrorBanner,
  Select,
  Sheet,
  TextInput,
  type SelectOption,
} from '@/components/ui';
import { useTheme } from '@/theme';
import type { PrimaryMediaKind } from '@/types';
import {
  CSV_IMPORT_LIMITS,
  CSV_MAPPED_FIELDS,
  type CsvMappedField,
  type PickCsvFilePort,
} from './csv-import';
import { resolveEffectiveConflictAction, useCsvImport } from './use-csv-import';

export interface CsvImportSheetProps {
  readonly visible: boolean;
  readonly scopeId: string;
  readonly onClose: () => void;
  readonly pickCsvFile?: PickCsvFilePort;
}

const UNMAPPED_HEADER_VALUE = '__none__';
const NO_DEFAULT_KIND_VALUE = '__none__';

const MEDIA_KIND_OPTIONS: readonly PrimaryMediaKind[] = [
  'movie',
  'series',
  'anime',
  'manga',
  'manhwa',
  'manhua',
];

export function CsvImportSheet({
  visible,
  scopeId,
  onClose,
  pickCsvFile,
}: CsvImportSheetProps): ReactElement {
  const { t } = useTranslation(['settings', 'common', 'library']);
  const { colors, spacing, typography, highContrast } = useTheme();
  const importer = useCsvImport(
    scopeId,
    pickCsvFile !== undefined ? { pickCsvFile } : undefined,
  );
  const [mappingExpanded, setMappingExpanded] = useState(false);

  const hasRequiredMapping =
    importer.columnMapping.title !== null &&
    (importer.columnMapping.kind !== null || importer.defaultKind !== null);

  const previewable =
    importer.csv.trim().length > 0 &&
    !importer.isPreviewing &&
    !importer.isImporting &&
    (importer.inspection.headers.length === 0 || hasRequiredMapping);

  const actionableRowExists = importer.previewRows.some((item) => {
    if (item.status === 'matched' || item.status === 'unmatched' || item.status === 'sourceFailed') {
      return true;
    }
    if (item.status === 'duplicateLibrary') {
      const override = importer.rowResolutions[item.row.rowNumber] ?? 'auto';
      return resolveEffectiveConflictAction(override, importer.conflictPolicy) === 'update';
    }
    return false;
  });

  const importable =
    importer.previewComplete &&
    !importer.isImporting &&
    (importer.result === null || importer.result.failed > 0) &&
    actionableRowExists;

  const headerOptions = useMemo<readonly SelectOption<string>[]>(
    () => [
      { value: UNMAPPED_HEADER_VALUE, label: t('settings:csv.mapping.unmapped') },
      ...importer.inspection.headers.map((header) => ({
        value: header,
        label: header,
      })),
    ],
    [importer.inspection.headers, t],
  );

  const defaultKindOptions = useMemo<readonly SelectOption<string>[]>(
    () => [
      { value: NO_DEFAULT_KIND_VALUE, label: t('settings:csv.mapping.unmapped') },
      ...MEDIA_KIND_OPTIONS.map((kind) => ({
        value: kind,
        label: t(`common:mediaKinds.${kind}`),
      })),
    ],
    [t],
  );

  const conflictSummary = useMemo(() => {
    let newCount = 0;
    let conflictCount = 0;
    let duplicateFileCount = 0;
    for (const item of importer.previewRows) {
      if (item.status === 'duplicateFile') duplicateFileCount += 1;
      else if (item.status === 'duplicateLibrary') conflictCount += 1;
      else newCount += 1;
    }
    return { newCount, conflictCount, duplicateFileCount };
  }, [importer.previewRows]);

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
      <View style={styles.filePickerRow}>
        <Button
          label={t('settings:csv.pickFile')}
          onPress={() => void importer.pickFile()}
          variant="outline"
          size="sm"
          loading={importer.isPickingFile}
          disabled={importer.isImporting}
          testID="settings-csv-pick-file"
        />
        {importer.pickedFileName !== null ? (
          <Badge label={importer.pickedFileName} tone="softAccent" />
        ) : null}
      </View>

      {importer.filePickerError !== null ? (
        <ErrorBanner
          tone="info"
          message={
            importer.filePickerError === 'nativePickerUnavailable'
              ? t('settings:csv.filePickerUnavailable')
              : t('settings:csv.fileReadFailed')
          }
          testID="settings-csv-file-picker-banner"
        />
      ) : null}

      <TextInput
        label={t('settings:csv.inputLabel')}
        value={importer.csv}
        onChangeText={importer.updateCsv}
        placeholder={t('settings:csv.placeholder')}
        hint={t('settings:csv.formatHint')}
        multiline
        numberOfLines={6}
        editable={!importer.isImporting}
        maxLength={CSV_IMPORT_LIMITS.inputCharacters + 1}
        autoCapitalize="none"
        autoCorrect={false}
        testID="settings-csv-input"
      />

      {importer.inspection.headers.length > 0 ? (
        <View
          style={[
            styles.panel,
            {
              backgroundColor: colors.surfaceRaised,
              borderColor: highContrast ? colors.border : colors.borderSubtle,
              borderWidth: highContrast ? 2 : 1,
            },
          ]}
          testID="settings-csv-mapping-section"
        >
          <View style={styles.panelHeader}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.label.fontSize,
                  fontWeight: '700',
                }}
              >
                {t('settings:csv.mapping.title')}
              </Text>
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.micro.fontSize,
                }}
              >
                {t('settings:csv.mapping.summary', {
                  columns: importer.inspection.headers.length,
                  rows: importer.inspection.totalDataRows,
                })}
              </Text>
            </View>
            <Button
              label={
                mappingExpanded || !hasRequiredMapping
                  ? t('settings:csv.mapping.hide')
                  : t('settings:csv.mapping.edit')
              }
              onPress={() => setMappingExpanded((prev) => !prev)}
              variant="ghost"
              size="sm"
              testID="settings-csv-mapping-toggle"
            />
          </View>

          {mappingExpanded || !hasRequiredMapping ? (
            <View style={{ gap: spacing.xs }}>
              {CSV_MAPPED_FIELDS.map((field: CsvMappedField) => (
                <Select
                  key={field}
                  variant="row"
                  label={t(`settings:csv.mapping.fields.${field}`)}
                  value={importer.columnMapping[field] ?? UNMAPPED_HEADER_VALUE}
                  options={headerOptions}
                  onChange={(nextValue) =>
                    importer.setColumnMappingField(
                      field,
                      nextValue === UNMAPPED_HEADER_VALUE ? null : nextValue,
                    )
                  }
                  testID={`settings-csv-map-${field}`}
                />
              ))}
              {importer.columnMapping.kind === null ? (
                <Select
                  variant="row"
                  label={t('settings:csv.mapping.defaultKindLabel')}
                  value={importer.defaultKind ?? NO_DEFAULT_KIND_VALUE}
                  options={defaultKindOptions}
                  onChange={(nextValue) => {
                    const matched = MEDIA_KIND_OPTIONS.find((item) => item === nextValue) ?? null;
                    importer.setDefaultKind(matched);
                  }}
                  testID="settings-csv-default-kind"
                />
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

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
        <View style={{ gap: spacing.xs }}>
          <View style={styles.summaryRow} testID="settings-csv-preview-summary">
            <Badge
              label={t('settings:csv.previewCounts.new', { count: conflictSummary.newCount })}
              tone="success"
            />
            <Badge
              label={t('settings:csv.previewCounts.conflicts', { count: conflictSummary.conflictCount })}
              tone={conflictSummary.conflictCount > 0 ? 'warning' : 'neutral'}
            />
            {conflictSummary.duplicateFileCount > 0 ? (
              <Badge
                label={t('settings:csv.previewCounts.duplicateFile', {
                  count: conflictSummary.duplicateFileCount,
                })}
                tone="neutral"
              />
            ) : null}
          </View>

          {conflictSummary.conflictCount > 0 ? (
            <View style={{ gap: 4 }}>
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.micro.fontSize,
                  fontWeight: '700',
                }}
              >
                {t('settings:csv.conflictPolicy.label')}
              </Text>
              <ChipRow accessibilityLabel={t('settings:csv.conflictPolicy.label')}>
                <Chip
                  label={t('settings:csv.conflictPolicy.skipExisting')}
                  selected={importer.conflictPolicy === 'skipExisting'}
                  onPress={() => importer.setConflictPolicy('skipExisting')}
                  testID="settings-csv-conflict-policy-skip"
                />
                <Chip
                  label={t('settings:csv.conflictPolicy.updateExisting')}
                  selected={importer.conflictPolicy === 'updateExisting'}
                  onPress={() => importer.setConflictPolicy('updateExisting')}
                  testID="settings-csv-conflict-policy-update"
                />
              </ChipRow>
            </View>
          ) : null}

          <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={{ gap: spacing.xs }}>
            {importer.previewRows.map(({ row, status }) => {
              const override = importer.rowResolutions[row.rowNumber] ?? 'auto';
              const effectiveConflict = resolveEffectiveConflictAction(
                override,
                importer.conflictPolicy,
              );
              const metaParts: string[] = [t(`common:mediaKinds.${row.kind}`)];
              if (row.status !== undefined) {
                metaParts.push(t(`library:statusesShort.${row.status}`));
              }
              if (row.score !== undefined && row.score !== null) {
                metaParts.push(`${row.score}/10`);
              }
              if (row.progress !== undefined && row.progress !== null) {
                metaParts.push(row.progress);
              }
              if (row.tags !== undefined && row.tags.length > 0) {
                metaParts.push(row.tags.join(', '));
              }

              return (
                <View
                  key={`${row.rowNumber}:${row.title}`}
                  style={[styles.row, { borderColor: colors.borderSubtle }]}
                  testID={`settings-csv-preview-row-${row.rowNumber}`}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ color: colors.text, fontSize: typography.body.fontSize }}>
                      {row.title}
                    </Text>
                    <Text
                      style={{ color: colors.muted, fontSize: typography.micro.fontSize }}
                      numberOfLines={1}
                    >
                      {metaParts.join(' · ')}
                    </Text>
                  </View>
                  <View style={styles.rowRight}>
                    <Text
                      style={{
                        color:
                          status === 'matched'
                            ? colors.success
                            : status === 'duplicateLibrary'
                              ? colors.warning
                              : colors.muted,
                        fontSize: typography.caption.fontSize,
                      }}
                    >
                      {t(`settings:csv.status.${status}`)}
                    </Text>
                    {status === 'duplicateLibrary' ? (
                      <Chip
                        label={
                          effectiveConflict === 'update'
                            ? t('settings:csv.conflictRowAction.update')
                            : t('settings:csv.conflictRowAction.skip')
                        }
                        selected={effectiveConflict === 'update'}
                        onPress={() =>
                          importer.setRowResolution(
                            row.rowNumber,
                            effectiveConflict === 'update' ? 'skip' : 'update',
                          )
                        }
                        testID={`settings-csv-row-override-${row.rowNumber}`}
                      />
                    ) : null}
                  </View>
                </View>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {importer.result !== null ? (
        <ErrorBanner
          tone={importer.result.failed > 0 || importer.result.scopeChanged ? 'warning' : 'info'}
          message={importer.result.scopeChanged
            ? t('settings:csv.scopeChanged', {
                added: importer.result.added,
                updated: importer.result.updated,
                skipped: importer.result.skipped,
                failed: importer.result.failed,
              })
            : t('settings:csv.result', {
                added: importer.result.added,
                updated: importer.result.updated,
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
  filePickerRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  panel: { borderRadius: 12, padding: 10, gap: 8 },
  panelHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  summaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  row: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowRight: { alignItems: 'flex-end', gap: 4 },
});
