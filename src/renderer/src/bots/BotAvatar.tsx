import { useBotAvatars, isImageAvatar } from './avatarStore'
import { PixelMascot } from '../components/PixelMascot'

export function BotAvatar({ avatar, className, emojiClassName }: {
  avatar?: string
  className?: string
  emojiClassName?: string
}) {
  const list = useBotAvatars()
  const value = avatar || ''
  if (value.startsWith('pixel:')) {
    const [name, color] = value.slice(6).split('|')
    return <PixelMascot seed={name} name={name} color={color} className={className ?? 'w-full h-full'} />
  }
  if (isImageAvatar(value)) {
    const image = list.find(a => a.name === value)
    if (image) return <img src={image.url} alt="" draggable={false} className={`object-cover select-none ${className ?? ''}`} />
    return <span className={`leading-none ${emojiClassName ?? ''}`}>🤖</span>
  }
  return <span className={`leading-none ${emojiClassName ?? ''}`}>{value || '🤖'}</span>
}
