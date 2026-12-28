import { useState } from 'react'
import { useI18n } from '../../i18n/I18nProvider'
import { downloadJson } from '../../lib/export'
import { useStudio } from '../../store/useStudio'
import { Button } from '../primitives/Button'
import { Section } from '../primitives/Section'

export function RecipePanel() {
  const { t } = useI18n()
  const recipes = useStudio(state => state.extraRecipes)
  const importRecipes = useStudio(state => state.importRecipes)
  const [json, setJson] = useState('')
  const [error, setError] = useState('')

  function apply() {
    try {
      importRecipes(json)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  return (
    <Section title={t('recipes.title')}>
      <label className="flex flex-col gap-2 text-caption">
        {t('recipes.json')}
        <textarea
          rows={4}
          spellCheck={false}
          className="rounded-control border p-2 font-mono"
          value={json}
          onChange={event => setJson(event.currentTarget.value)}
        />
      </label>
      <Button onClick={apply}>{t('recipes.import')}</Button>
      <Button onClick={() => downloadJson('recipes.json', { version: 1, recipes })}>
        {t('recipes.export')}
      </Button>
      {error && (
        <p role="alert">
          {t('recipes.error')}: {error}
        </p>
      )}
      <ul>
        {recipes.map(recipe => (
          <li key={recipe.id}>{recipe.id}</li>
        ))}
      </ul>
    </Section>
  )
}
