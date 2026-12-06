import React, { useState } from 'react'
import { Image, Pressable, ScrollView, View } from 'react-native'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { closeWebBrowser, openWebBrowser } from '@/lib/web'
import { updateUrl } from '@/states/ui'
import { NouText } from '../NouText'

const services = [
  { name: 'YouTube', url: 'https://m.youtube.com/', icon: 'https://www.youtube.com/favicon.ico', app: true },
  { name: 'Music', url: 'https://music.youtube.com/', icon: 'https://music.youtube.com/favicon.ico', app: true },
  { name: 'PK Vidéocaster', url: '', icon: '', app: false },
  { name: 'X', url: 'https://x.com/', icon: 'https://x.com/favicon.ico', app: false },
  { name: 'Instagram', url: 'https://www.instagram.com/', icon: 'https://www.instagram.com/favicon.ico', app: false },
  { name: 'Facebook', url: 'https://www.facebook.com/', icon: 'https://www.facebook.com/favicon.ico', app: false },
]

export function ServiceSelector() {
  return (
    // A horizontal ScrollView grows by default (flexGrow: 1); in a column it would
    // share the free height with the page, so the bar keeps only its content height.
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, flexShrink: 0 }}
      contentContainerStyle={{ alignItems: 'center', gap: 6, paddingHorizontal: 6, paddingVertical: 5 }}
    >
      {services.map((service) => (
        <Pressable key={service.name} accessibilityRole="button" accessibilityLabel={service.name}
          className="flex-row items-center gap-1 rounded-full bg-zinc-100 px-2 py-1.5 dark:bg-zinc-800"
          onPress={() => {
            if (service.app) {
              closeWebBrowser()
              updateUrl(service.url)
            } else {
              openWebBrowser(service.url)
            }
          }}>
          <ServiceIcon name={service.name} icon={service.icon} />
          <NouText className="text-xs font-medium">{service.name}</NouText>
        </Pressable>
      ))}
    </ScrollView>
  )
}

function ServiceIcon({ name, icon }: { name: string; icon: string }) {
  const [failed, setFailed] = useState(false)
  if (icon && !failed) return <Image source={{ uri: icon }} onError={() => setFailed(true)} style={{ width: 16, height: 16 }} />
  if (name === 'PK Vidéocaster') return <View><MaterialIcons name="ondemand-video" size={16} color="#6366f1" /></View>
  return <NouText className="text-xs font-bold">{name.charAt(0)}</NouText>
}
