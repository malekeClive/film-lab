import { useState } from 'react'
import { BAND_HUES } from '@/lib/engine/grade'
import {
  isNeutralBand, isNeutralMixer, MIXER_BANDS, MIXER_KEYS, NEUTRAL_MIXER, type MixerBand, type MixerKey,
} from '@/lib/recipes/recipe'
import { updateRecipe, useEditor } from '@/state/editor-store'
import { AdjustmentSlider } from './AdjustmentSlider'
import { OptionPicker } from './OptionPicker'
import { PanelSection } from './PanelSection'

const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1)

function setBand(band: MixerBand, key: MixerKey, value: number): void {
  const { mixer } = useEditor.getState().recipe
  updateRecipe({ mixer: { ...mixer, [band]: { ...mixer[band], [key]: value } } })
}

export function ColorMixerSection() {
  const [band, setSelected] = useState<MixerBand>('red')
  const mixer = useEditor((state) => state.recipe.mixer)
  const name = capitalize(band)
  return (
    <PanelSection
      title="Color Mixer"
      reset={{ enabled: !isNeutralMixer(mixer), onReset: () => updateRecipe({ mixer: NEUTRAL_MIXER }) }}
    >
      <OptionPicker
        label="Color to adjust"
        value={band}
        onChange={setSelected}
        options={MIXER_BANDS.map((key) => ({
          value: key,
          label: capitalize(key),
          edited: !isNeutralBand(mixer[key]),
          color: `hsl(${BAND_HUES[key]} 70% 55%)`,
        }))}
      />
      <div className="space-y-1.5">
        {MIXER_KEYS.map((key) => (
          <AdjustmentSlider
            key={key}
            label={`${name} ${key}`}
            value={mixer[band][key]}
            onChange={(value) => setBand(band, key, value)}
          />
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        For black and white, set Saturation in Basic to -100. Luminance here then sets how bright each color turns.
      </p>
    </PanelSection>
  )
}
