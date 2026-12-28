import { ENGINE_NAMES, type EngineName } from '@sigilgen/types'
import { ENGINE_LABEL } from '../../lib/engines'
import { ALL_PALETTES, ALL_FONTS, ALL_ICONS } from '../../lib/resources'
import { useI18n } from '../../i18n/I18nProvider'
import { completeDirections, MAX_DIRECTIONS } from '../../lib/directions'
import { useStudio } from '../../store/useStudio'
import { Button } from '../primitives/Button'
import { Section } from '../primitives/Section'
import { SelectField } from '../primitives/SelectField'
import { TextField } from '../primitives/TextField'
import { Toggle } from '../primitives/Toggle'

/**
 * The brand-direction hypotheses.
 *
 * The generator cannot know what an arbitrary brand name means, and hardcoding a recipe per meaning
 * does not scale. This panel lets the reader write the meaning or positioning hypothesis for each
 * direction; the generator turns every complete row into algorithmically drawn concepts, with any
 * concept or mood match preserved and a deterministic procedural fallback otherwise. Incomplete rows
 * stay as drafts and are left out of generation.
 */
export function DirectionsPanel() {
  const { t } = useI18n()
  const directions = useStudio(state => state.directions)
  const directionsMode = useStudio(state => state.directionsMode)
  const addDirection = useStudio(state => state.addDirection)
  const updateDirection = useStudio(state => state.updateDirection)
  const removeDirection = useStudio(state => state.removeDirection)
  const setDirectionsMode = useStudio(state => state.setDirectionsMode)

  const complete = completeDirections(directions).length
  const exploring = directionsMode && complete > 0

  return (
    <Section
      title={t('directions.title')}
      action={
        directions.length === 0 ? undefined : (
          <span className="type-caption tabular-nums text-ink-faint">
            {directions.length}/{MAX_DIRECTIONS}
          </span>
        )
      }
    >
      <p className="type-caption text-ink-faint">{t('directions.hint')}</p>
      {directions.length === 0 ? null : (
        <div className="flex flex-col gap-3">
          {directions.map((direction, index) => (
            <div
              key={direction.id}
              className="flex flex-col gap-2 rounded-card border border-[var(--hairline)] p-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="type-caps text-ink-faint">
                  {t('directions.item', { index: index + 1 })}
                </span>
                <button
                  type="button"
                  aria-label={t('directions.remove')}
                  title={t('directions.remove')}
                  onClick={() => {
                    removeDirection(direction.id)
                  }}
                  className="-my-1 flex h-8 w-7 shrink-0 items-center justify-center rounded-chip
                    text-caption text-ink-faint transition-colors duration-fast hover:text-ink"
                >
                  ×
                </button>
              </div>
              <TextField
                id={`field-direction-title-${direction.id}`}
                label={t('directions.name')}
                hint={t('directions.nameHint')}
                value={direction.title}
                autoComplete="off"
                spellCheck={false}
                placeholder="Primary"
                onChange={event => {
                  updateDirection(direction.id, { title: event.currentTarget.value })
                }}
              />
              <div className="grid grid-cols-2 gap-3">
                <SelectField
                  label={t('directionOverride.engine')}
                  value={direction.engine ?? ''}
                  options={[
                    { value: '', label: t('directionOverride.shared') },
                    ...ENGINE_NAMES.map(value => ({ value, label: t(ENGINE_LABEL[value]) })),
                  ]}
                  onChange={value =>
                    updateDirection(direction.id, {
                      engine: value ? (value as EngineName) : undefined,
                    })
                  }
                />
                <SelectField
                  label={t('directionOverride.palette')}
                  value={direction.palette ?? ''}
                  options={[
                    { value: '', label: t('directionOverride.shared') },
                    ...ALL_PALETTES.map(item => ({ value: item.id, label: item.id })),
                  ]}
                  onChange={value => updateDirection(direction.id, { palette: value || undefined })}
                />
                <SelectField
                  label={t('directionOverride.font')}
                  value={direction.font ?? ''}
                  options={[
                    { value: '', label: t('directionOverride.shared') },
                    ...ALL_FONTS.map(item => ({ value: item.id, label: item.family })),
                  ]}
                  onChange={value => updateDirection(direction.id, { font: value || undefined })}
                />
                <SelectField
                  label={t('directionOverride.icon')}
                  value={direction.icon ?? ''}
                  options={[
                    { value: '', label: t('directionOverride.shared') },
                    ...ALL_ICONS.map(item => ({ value: item.key, label: item.key })),
                  ]}
                  onChange={value => updateDirection(direction.id, { icon: value || undefined })}
                />
                <SelectField
                  label={t('field.variations')}
                  value={String(direction.variations ?? '')}
                  options={[
                    { value: '', label: t('directionOverride.shared') },
                    ...['1', '2', '3', '4', '5', '6'].map(value => ({ value, label: value })),
                  ]}
                  onChange={value =>
                    updateDirection(direction.id, { variations: value ? Number(value) : undefined })
                  }
                />
              </div>
              <TextField
                id={`field-direction-meaning-${direction.id}`}
                label={t('directions.meaning')}
                hint={t('directions.meaningHint')}
                value={direction.meaning}
                autoComplete="off"
                spellCheck={false}
                placeholder="A precise, angular studio identity"
                onChange={event => {
                  updateDirection(direction.id, { meaning: event.currentTarget.value })
                }}
              />
            </div>
          ))}
        </div>
      )}
      <Button
        size="sm"
        variant="secondary"
        className="w-full"
        disabled={directions.length >= MAX_DIRECTIONS}
        onClick={addDirection}
      >
        {t('directions.add')}
      </Button>
      <Toggle
        checked={exploring}
        disabled={complete === 0}
        onChange={setDirectionsMode}
        label={t('directions.explore')}
      />
      {complete === 0 ? (
        <p className="type-caption text-ink-faint">{t('directions.needMeaning')}</p>
      ) : null}
    </Section>
  )
}
