import { useEffect, useState } from 'react'
import { BackHandler, Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Icon from '@react-native-vector-icons/material-design-icons'
import { t } from 'i18next'
import { closeWebBrowser, openWebBrowser } from '@/lib/web'
import { openServiceHome } from '@/lib/service-home'
import { NouText } from '../NouText'

const services = [
  { name: 'YouTube', icon: 'youtube', color: '#c91627', url: 'https://m.youtube.com/' },
  { name: 'Music', icon: 'music-circle', color: '#ae173e', url: 'https://music.youtube.com/' },
  { name: 'PK Vidéocaster', icon: 'cast', color: '#5345aa', url: '' },
  { name: 'X', icon: null, color: '#171717', url: 'https://x.com/' },
  { name: 'Instagram', icon: 'instagram', color: '#a32e69', url: 'https://www.instagram.com/' },
  { name: 'Facebook', icon: 'facebook', color: '#215da7', url: 'https://www.facebook.com/' },
] as const

export function ServiceSelector() {
  const [expanded, setExpanded] = useState(false)
  const insets = useSafeAreaInsets()
  useEffect(() => {
    if (!expanded) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setExpanded(false); return true })
    return () => sub.remove()
  }, [expanded])

  const button = {
    position: 'absolute' as const, width: 48, height: 48, borderRadius: 24,
    alignItems: 'center' as const, justifyContent: 'center' as const,
  }
  // Clear of the page's own bottom bar, which most sites keep at the very edge.
  const bottom = insets.bottom + 108
  const right = insets.right + 18
  return <View style={[StyleSheet.absoluteFill, { zIndex: 12 }]} pointerEvents="box-none">
    {expanded && <>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: '#0006' }]}
        accessibilityLabel={t('web.closeMenu')} onPress={() => setExpanded(false)} />
      {services.map((service, index) => {
        const angle = index * Math.PI / (2 * (services.length - 1))
        return <Pressable key={service.name} accessibilityRole="button" accessibilityLabel={service.name}
          style={{ ...button, backgroundColor: service.color, bottom: bottom + 168 * Math.sin(angle), right: right + 168 * Math.cos(angle) }}
          onPress={() => {
            setExpanded(false)
            if (service.name === 'YouTube' || service.name === 'Music') {
              closeWebBrowser()
              openServiceHome(service.url)
            } else openWebBrowser(service.url)
          }}>
          {service.icon ? <Icon name={service.icon} color="white" size={25} /> : <NouText style={{ color: 'white', fontSize: 24 }}>𝕏</NouText>}
        </Pressable>
      })}
    </>}
    <Pressable style={{ ...button, bottom, right, backgroundColor: '#4338a0', elevation: 3 }}
      accessibilityRole="button" accessibilityLabel={t('web.services')} accessibilityState={{ expanded }}
      onPress={() => setExpanded(!expanded)}>
      <Icon name={expanded ? 'close' : 'apps'} size={24} color="white" />
    </Pressable>
  </View>
}
