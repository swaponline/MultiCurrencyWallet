import React from 'react'
import actions from 'redux/actions'
import { connect } from 'redaction'
import { sameAddress } from 'common/domain/walletSelection'
import config from 'helpers/externalConfig'
import cssModules from 'react-css-modules'
import styles from './PrivateKeysModal.scss'
import Copy from 'components/ui/Copy/Copy'
import Modal from 'components/modal/Modal/Modal'
import { Button } from 'components/controls'
import { FormattedMessage, defineMessages, injectIntl } from 'react-intl'

const title = defineMessages({
  PrivateKeysModal: {
    id: 'ImCAUTIONport',
    defaultMessage: 'CAUTION!',
  },
})

// Resolve only the requested internal wallet while this dialog is mounted.
// The public wallet list and the modal action carry no signing material.
function selectedKey(user, data) {
  if (!data?.address || !data.currency || config.opts.hideShowPrivateKey || config.opts.ui?.disableInternalWallet) return
  const { address, currency, tokenKey } = data
  const token = tokenKey && user.tokensData[tokenKey]
  if (tokenKey && (!token || token.isMetamask || token.currency !== currency || !sameAddress(address, token.address))) return
  const ticker = tokenKey ? token.baseCurrency?.toUpperCase() : currency
  if (!ticker) return
  const wallets = [
    user[ticker.toLowerCase() + 'Data'], user.btcMultisigSMSData, user.btcMultisigPinData,
    user.btcMultisigUserData, ...(user.btcMultisigUserData?.wallets || []),
  ]
  const wallet = wallets.find(item => item && !item.isMetamask && item.currency === ticker && sameAddress(address, item.address))
  return wallet?.privateKey
}

@connect(({ user }, { data }) => ({ walletKey: selectedKey(user, data) }))
@cssModules(styles, { allowMultiple: true })
class PrivateKeysModal extends React.PureComponent<any, any> {
  handleCloseModal = () => {
    const { name } = this.props

    actions.modals.close(name)
  }

  render() {
    const { name, intl, data, walletKey } = this.props

    return (
      <Modal
        name={name}
        showCloseButton
        onClose={this.handleCloseModal}
        title={intl.formatMessage(title.PrivateKeysModal)}
      >
        <section styleName="content">
          {walletKey ? (
            <>
              <p styleName="text">
                <FormattedMessage
                  id="privateKeyCurrency"
                  defaultMessage="Your {cur} private key"
                  values={{ cur: data.fullName }}
                />
              </p>
              <p styleName="key" className="ym-hide-content">{walletKey}</p>
              <Copy text={walletKey}>
                <Button brand>
                  <FormattedMessage id="FeeControler49" defaultMessage="Copy" />
                </Button>
              </Copy>
            </>
          ) : (
            <FormattedMessage id="walletKeyUnavailable" defaultMessage="The private key for this wallet is unavailable." />
          )}
        </section>
      </Modal>
    )
  }
}

export default injectIntl(PrivateKeysModal)
