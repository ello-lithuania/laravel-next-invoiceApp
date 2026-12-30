import { fireEvent, render, screen } from '@testing-library/react'
import PaidDate from '@/components/invoices/PaidDate'

const open = () => {
  fireEvent.click(screen.getByRole('button'))
  return screen.getByLabelText('Paid on')
}

describe('PaidDate', () => {
  it('shows nothing until the invoice is paid', () => {
    const { container } = render(<PaidDate paidAt={null} onChange={jest.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('saves a corrected date once, on blur', () => {
    const onChange = jest.fn()
    render(<PaidDate paidAt="2026-12-30T00:00:00.000000Z" onChange={onChange} />)
    expect(screen.getByRole('button')).toHaveTextContent('30 Dec 2026')

    const input = open()
    fireEvent.change(input, { target: { value: '2026-12-28' } })
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.blur(input)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith('2026-12-28')
  })

  it('does not save an unchanged, cleared or cancelled date', () => {
    const onChange = jest.fn()
    render(<PaidDate paidAt="2026-12-30" onChange={onChange} />)

    fireEvent.blur(open())
    const cleared = open()
    fireEvent.change(cleared, { target: { value: '' } })
    fireEvent.blur(cleared)
    const cancelled = open()
    fireEvent.change(cancelled, { target: { value: '2026-12-01' } })
    fireEvent.keyDown(cancelled, { key: 'Escape' })

    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('button')).toBeInTheDocument()
  })
})
