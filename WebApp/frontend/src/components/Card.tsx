import type { ReactNode } from 'react'

const sizes = {
  small: 'max-w-sm',
  medium: 'max-w-md',
  large: 'max-w-2xl',
  full: 'w-full h-full flex flex-col min-h-0 overflow-hidden',
}


type CardProps = {
  children: ReactNode
  mainText: string
  secondaryText: string
  size?: keyof typeof sizes
}

export const Card = ({ children, mainText, secondaryText, size = 'medium' }: CardProps) => (
  <div className={`${sizes[size]} rounded-lg border border-gray-300 shadow-sm`}>
    <div className="p-2 text-lg text-left text-black font-bold shrink-0">
      {mainText}
      <div className="text-sm font-light">
        {secondaryText}
      </div>
    </div>
    {/* Add flex-1 min-h-0 so this wrapper fills the remaining height of Card */}
    <div className="flex-1 min-h-0">
      {children}
    </div>
  </div>
)