import { isChromelessService } from './web-service-mode'

export type RoutedTab = { id: string; url: string; service?: string }

export function isBrowserHome(url: string | undefined, target: string, open: boolean): boolean {
  return (url ?? 'about:blank') === 'about:blank' && !(open && target)
}

export function browserTabs<T extends RoutedTab>(tabs: T[]): T[] {
  return tabs.filter((tab) => !isChromelessService(tab.service))
}

export function requestedTab<T extends RoutedTab>(tabs: T[], url: string, service: string): T | undefined {
  const key = url || 'about:blank'
  return tabs.find((tab) => service
    ? tab.service === service
    : !isChromelessService(tab.service) && tab.url === key)
}
