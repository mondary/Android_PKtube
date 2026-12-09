import { useId } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Circle, Defs, LinearGradient, Rect, Stop, Text as SvgText } from 'react-native-svg'

/**
 * Artwork for a source we only know by name: a deep gradient, two glows and the
 * site's initial as a watermark. No invented poster, no remote image to load.
 */
const PALETTES: [string, string, string][] = [
  ['#312e81', '#7c3aed', '#c4b5fd'],
  ['#0c4a6e', '#0e7490', '#67e8f9'],
  ['#7f1d1d', '#ea580c', '#fdba74'],
  ['#064e3b', '#0f766e', '#6ee7b7'],
  ['#831843', '#be185d', '#f9a8d4'],
  ['#1e3a8a', '#2563eb', '#93c5fd'],
  ['#422006', '#b45309', '#fcd34d'],
  ['#3b0764', '#9333ea', '#e9d5ff'],
]

export const sitePalette = (seed: string) => {
  let hash = 0
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) | 0
  }
  return PALETTES[Math.abs(hash) % PALETTES.length]
}

export const siteInitial = (name: string) => Array.from(name.trim())[0]?.toUpperCase() || '?'

export const SiteArt = ({ seed, title }: { seed: string; title: string }) => {
  const [from, to, glow] = sitePalette(seed)
  // SVG ids are global to the document on web: keep every instance unique.
  const key = useId().replace(/[^a-zA-Z0-9]/g, '')
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id={`pk-art-${key}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={from} />
            <Stop offset="1" stopColor={to} />
          </LinearGradient>
          <LinearGradient id={`pk-sheen-${key}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#ffffff" stopOpacity="0.16" />
            <Stop offset="0.5" stopColor="#ffffff" stopOpacity="0" />
          </LinearGradient>
          <LinearGradient id={`pk-scrim-${key}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#000000" stopOpacity="0" />
            <Stop offset="0.42" stopColor="#000000" stopOpacity="0.04" />
            <Stop offset="1" stopColor="#000000" stopOpacity="0.86" />
          </LinearGradient>
        </Defs>
        <Rect width="320" height="200" fill={`url(#pk-art-${key})`} />
        <Circle cx="286" cy="6" r="132" fill={glow} fillOpacity="0.34" />
        <Circle cx="18" cy="210" r="96" fill={glow} fillOpacity="0.22" />
        <SvgText
          x="160"
          y="176"
          textAnchor="middle"
          fill="#ffffff"
          fillOpacity="0.15"
          fontSize="156"
          fontWeight="800"
        >
          {siteInitial(title)}
        </SvgText>
        <Rect width="320" height="200" fill={`url(#pk-sheen-${key})`} />
        <Rect width="320" height="200" fill={`url(#pk-scrim-${key})`} />
      </Svg>
    </View>
  )
}
