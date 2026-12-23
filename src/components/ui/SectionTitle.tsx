import React from 'react';
import { Text } from 'react-native';

interface SectionTitleProps {
  children: React.ReactNode;
}

export const SectionTitle = ({ children }: SectionTitleProps) => (
  <Text accessibilityRole='header' className='text-base font-semibold text-neutral-300'>
    {children}
  </Text>
);
