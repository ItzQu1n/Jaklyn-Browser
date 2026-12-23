import { Rpc } from '@opencode/plugin/rpc';

/**
 * Contract between the server half (which talks to the Jaklyn bridge socket)
 * and the GUI half (which only knows this interface).
 */
export const Jaklyn = Rpc.define({
  id: 'jaklyn',
  methods: {
    status: {
      input: { type: 'object', additionalProperties: false },
      output: { type: 'object', additionalProperties: true },
    },
    tabs: {
      input: { type: 'object', additionalProperties: false },
      output: { type: 'object', additionalProperties: true },
    },
    read: {
      input: {
        type: 'object',
        properties: { id: { type: 'number' } },
        additionalProperties: false,
      },
      output: { type: 'object', additionalProperties: true },
    },
  },
  events: {},
});
