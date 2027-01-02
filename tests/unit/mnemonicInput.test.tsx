import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { IntlProvider } from 'react-intl'
import MnemonicInput from 'components/forms/MnemonicInput/MnemonicInput'

const runtime = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
const beforeAct = runtime.IS_REACT_ACT_ENVIRONMENT
const onChange = jest.fn()
const fetchSpy = jest.fn().mockResolvedValue({})
const fetchDescriptor = Object.getOwnPropertyDescriptor(window, 'fetch')
let container: HTMLDivElement
let root: Root
let input: HTMLInputElement

beforeAll(() => { runtime.IS_REACT_ACT_ENVIRONMENT = true })
afterAll(() => { runtime.IS_REACT_ACT_ENVIRONMENT = beforeAct })

beforeEach(() => {
  jest.clearAllMocks()
  Object.defineProperty(window, 'fetch', { configurable: true, value: fetchSpy })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => {
    root.render(
      <IntlProvider locale="en">
        <MnemonicInput onChange={onChange} fullWidth />
      </IntlProvider>
    )
  })
  input = container.querySelector<HTMLInputElement>('.mnemonicInput .react-tags input')!
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  if (fetchDescriptor) Object.defineProperty(window, 'fetch', fetchDescriptor)
  else Reflect.deleteProperty(window, 'fetch')
})

function enter(value: string) {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

test('editing a word and pasting incomplete text stay local', () => {
  enter('zzfixture')
  expect(input.value).toBe('zzfixture')
  enter('zzfixture zzother')
  enter('')
  expect(onChange).not.toHaveBeenCalled()
  expect(fetchSpy).not.toHaveBeenCalled()
})

test('pasting twelve local tags reports the value once and clears the input', () => {
  const tags = Array.from({ length: 12 }, (_, index) => 'zzfixture' + index)
  enter(tags.join('  '))
  expect(onChange).toHaveBeenCalledTimes(1)
  expect(onChange).toHaveBeenCalledWith(tags.join(' '))
  expect(input.value).toBe('')
  expect(fetchSpy).not.toHaveBeenCalled()
})

test('accepting and removing a local dictionary word works offline', () => {
  enter('about')
  act(() => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  expect(onChange).toHaveBeenLastCalledWith('about')
  act(() => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
  })
  expect(onChange).toHaveBeenLastCalledWith('')
  expect(fetchSpy).not.toHaveBeenCalled()
})
