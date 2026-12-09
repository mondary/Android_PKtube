import { View } from 'react-native'
import { NouText } from '../NouText'

export const PkBadge = () => (
  <View className="rounded-full bg-indigo-500/15 px-2 py-0.5">
    <NouText className="text-[10px] font-bold tracking-[0.08em] text-indigo-500">PK</NouText>
  </View>
)
