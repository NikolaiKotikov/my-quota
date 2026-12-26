interface BrandIconProps {
  src: string;
  alt: string;
  size?: 'small' | 'default' | 'large';
}

export function BrandIcon({ src, alt, size = 'default' }: BrandIconProps) {
  return <img className={`brand-icon brand-icon--${size}`} src={src} alt={alt} />;
}
