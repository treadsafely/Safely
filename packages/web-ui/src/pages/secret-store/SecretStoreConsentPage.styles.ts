import { css } from '@safely/web-ui/styled-system/css';

export const acknowledgementStyles = css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12',
    width: '100%',
    padding: '16',
    borderRadius: 'sm',
    backgroundColor: 'background.secondary',
    cursor: 'pointer'
});

export const learnMoreStyles = css({
    color: 'text.link',
    backgroundColor: 'transparent',
    borderWidth: '0',
    padding: '0',
    font: 'inherit',
    cursor: 'pointer'
});
