// @vitest-environment happy-dom
import { useState } from 'react'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { NumberInput } from '../src/components/panels/NumberInput'

afterEach(cleanup)

function Field({ start, ...limits }: { start: number; min?: number; max?: number }) {
  const [value, setValue] = useState(start)
  return (
    <>
      <NumberInput value={value} onValueChange={setValue} {...limits} />
      <output>{value}</output>
    </>
  )
}

function setup(field: React.ReactElement) {
  const { container } = render(field)
  const input = container.querySelector('input')!
  return { input, value: () => Number(container.querySelector('output')!.textContent) }
}

/** What the browser reports while "-50" is typed: "-" alone is not a number, so the value is empty. */
function type(input: HTMLInputElement, values: string[]) {
  for (const value of values) fireEvent.change(input, { target: { value } })
}

describe('NumberInput', () => {
  it('lets a negative payoff be typed', () => {
    const { input, value } = setup(<Field start={-20} />)
    type(input, [''])
    expect(input.value).toBe('') // not "0": that would make the next key a positive number
    type(input, ['-5', '-50'])
    expect(value()).toBe(-50)
  })

  it('keeps the value within its limits', () => {
    const { input, value } = setup(<Field start={0.4} min={0} max={1} />)
    type(input, ['40'])
    expect(value()).toBe(1)
    fireEvent.blur(input)
    expect(input.value).toBe('1')
  })

  it('treats a field that is left empty as 0', () => {
    const { input, value } = setup(<Field start={7} />)
    type(input, [''])
    expect(value()).toBe(7)
    fireEvent.blur(input)
    expect(value()).toBe(0)
    expect(input.value).toBe('0')
  })
})
