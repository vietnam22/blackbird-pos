import { useState, useEffect, useRef } from 'react'
import { checkPhone } from '../../server/phone.js'
import { api } from '../utils/api'
import { likelyCashAmounts } from '../utils/cash'

const PAYMENT_MODES = [
  { id: 'cash', label: '💵 Cash', color: '#2d5a2d' },
  { id: 'qr', label: '📱 QR', color: '#2d4a6d' },
  { id: 'credit', label: '📝 Credit', color: '#6d4a2d' },
  { id: 'cash_qr', label: '💵+📱 Split', color: '#4a4a6d' },
  // Part paid now (cash and/or QR), the rest on a creditor's account
  { id: 'partial', label: '📝 Credit + 💵/📱', color: '#8b4a6d' },
]

// Pays a whole table, or a split ("sub") bill when isSplit. `total` comes from the
// shared tab rules: items, plus any extra towards the table, minus anything already
// paid by earlier split bills.
function SettleView({ table, items, total, isSplit = false, extraTowardTable = 0, prepaidAmount = 0, customerName, onBack, onConfirm, user }) {
  const [selectedPayment, setSelectedPayment] = useState(null)
  const [cashAmount, setCashAmount] = useState('')
  // Cash payments: what the customer handed over, so the screen can show the change
  const [tendered, setTendered] = useState('')
  const [qrAmount, setQrAmount] = useState('')
  // QR paid in several goes (friends paying their share): the amount of each payment
  const [qrSeveral, setQrSeveral] = useState(false)
  const [qrParts, setQrParts] = useState(['', ''])
  const [creditPart, setCreditPart] = useState('')
  const [processing, setProcessing] = useState(false)
  const [showSuccess, setShowSuccess] = useState(false)
  const [completedBillInfo, setCompletedBillInfo] = useState(null)
  // Ref flips synchronously so even rapid double-taps before a re-render are ignored
  const savingRef = useRef(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)

  const capitalizeFirstLetter = (str) => {
    if (!str) return str
    return str.split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
  }
  
  const [creditors, setCreditors] = useState([])
  const [selectedCreditor, setSelectedCreditor] = useState(null)
  const [showCreditorList, setShowCreditorList] = useState(false)
  const [creditorSearch, setCreditorSearch] = useState('')
  const [showAddCreditor, setShowAddCreditor] = useState(false)
  const [newCreditorName, setNewCreditorName] = useState('')
  const [newCreditorPhone, setNewCreditorPhone] = useState('')
  const [addingCreditor, setAddingCreditor] = useState(false)
  const [addCreditorError, setAddCreditorError] = useState('')

  const isCounter = table === 'Counter'

  useEffect(() => { loadCreditors() }, [])

  const loadCreditors = async () => {
    const [data, settings] = await Promise.all([api.getCreditors(), api.getSettings()])
    setCreditors(data.creditors || [])
    setCreditLimit(settings.creditLimit ?? null)
  }

  // Credit limit: the most one person may owe. The server enforces it too.
  const [creditLimit, setCreditLimit] = useState(null)
  const creditRoom = selectedCreditor && creditLimit != null ? Math.max(0, creditLimit - (selectedCreditor.balance || 0)) : Infinity
  const creditAsked = selectedPayment === 'credit' ? total : selectedPayment === 'partial' ? (parseInt(creditPart) || 0) : 0
  const overLimit = !!selectedCreditor && creditAsked > creditRoom

  const filteredCreditors = creditors.filter(c => c.name.toLowerCase().includes(creditorSearch.toLowerCase()))

  const groupedItems = items.reduce((acc, item) => {
    const existing = acc.find(g => g.name === item.name && g.price === item.price)
    if (existing) { existing.quantity += 1 } else { acc.push({ name: item.name, price: item.price, quantity: 1 }) }
    return acc
  }, [])

  const num = (v) => parseInt(v) || 0
  const partialSum = num(cashAmount) + num(qrAmount) + num(creditPart)

  // Change to give back for a cash payment (optional: blank means exact / not entered)
  const tenderedNum = parseInt(tendered) || 0
  const cashShort = selectedPayment === 'cash' && tendered !== '' && tenderedNum < total
  const changeDue = selectedPayment === 'cash' && tendered !== '' && tenderedNum >= total ? tenderedNum - total : null
  // Quick buttons: exact, then the bill rounded up to the notes customers hand over
  const quickCash = likelyCashAmounts(total)

  // Several QR payments: each must be filled in and together equal the bill
  const qrPartNums = qrParts.map(v => parseInt(v) || 0)
  const qrPartsSum = qrPartNums.reduce((t, v) => t + v, 0)
  const qrLeft = total - qrPartsSum
  const severalQr = selectedPayment === 'qr' && qrSeveral
  const qrPartsOk = qrPartNums.every(v => v > 0) && qrLeft === 0
  const setQrPart = (i, v) => setQrParts(parts => parts.map((p, j) => (j === i ? v.replace(/[^0-9]/g, '') : p)))

  const validatePayment = () => {
    if (!selectedPayment) return false
    if (severalQr && !qrPartsOk) return false
    if (overLimit) return false
    if (cashShort) return false
    if (selectedPayment === 'credit') return !!selectedCreditor
    if (selectedPayment === 'cash_qr') return num(cashAmount) + num(qrAmount) === total
    if (selectedPayment === 'partial') {
      return !!selectedCreditor && num(creditPart) > 0 && num(cashAmount) + num(qrAmount) > 0 && partialSum === total
    }
    return true
  }

  const canConfirm = validatePayment()

  const getPaymentLabel = () => {
    if (selectedPayment === 'partial') {
      const paid = [num(cashAmount) && `Cash Rs. ${num(cashAmount)}`, num(qrAmount) && `QR Rs. ${num(qrAmount)}`].filter(Boolean).join(' + ')
      return `${paid} + Credit Rs. ${num(creditPart)} (${selectedCreditor?.name})`
    }
    if (selectedPayment === 'cash_qr') return `Cash Rs. ${cashAmount} + QR Rs. ${qrAmount}`
    if (severalQr) return `📱 QR in ${qrPartNums.length} payments: ${qrPartNums.map(n => `Rs. ${n}`).join(' + ')}`
    const mode = PAYMENT_MODES.find(m => m.id === selectedPayment)
    return mode?.label || selectedPayment
  }

  const handleConfirm = async () => {
    if (!canConfirm || processing) return
    setProcessing(true)
    let paymentDetails = { mode: selectedPayment, creditName: null, creditorId: null, cashAmount: null, qrAmount: null, partialPayment: null }
    if (selectedPayment === 'partial') {
      const cash = num(cashAmount), qr = num(qrAmount)
      paymentDetails = {
        mode: 'partial', creditName: selectedCreditor?.name, creditorId: selectedCreditor?.id,
        partialPayment: { cashAmount: cash, qrAmount: qr, paidAmount: cash + qr, paidMethod: cash && qr ? 'cash_qr' : cash ? 'cash' : 'qr', creditAmount: num(creditPart) },
      }
    } else if (selectedPayment === 'credit') {
      paymentDetails.creditName = selectedCreditor?.name
      paymentDetails.creditorId = selectedCreditor?.id
    } else if (selectedPayment === 'cash_qr') {
      paymentDetails.cashAmount = parseInt(cashAmount)
      paymentDetails.qrAmount = parseInt(qrAmount)
    } else if (severalQr) {
      paymentDetails.qrPayments = qrPartNums
    }
    setCompletedBillInfo({ table, customerName, total, paymentLabel: getPaymentLabel(), paymentDetails, changeDue })
    setShowSuccess(true)
    setProcessing(false)
  }

  const handleSuccessOk = async () => {
    if (!completedBillInfo || savingRef.current) return
    savingRef.current = true
    setSaving(true)
    setSaveError(null)
    const result = await onConfirm(completedBillInfo.paymentDetails)
    if (!result?.success) {
      // Unlock so staff can retry (e.g. the server was unreachable)
      savingRef.current = false
      setSaving(false)
      setSaveError(result?.error || 'Could not save the bill. Please try again.')
    }
  }

  const handleCashQrChange = (field, value) => {
    const numValue = value.replace(/[^0-9]/g, '')
    if (field === 'cash') { setCashAmount(numValue); const cash = parseInt(numValue) || 0; if (cash <= total) setQrAmount(String(total - cash)) }
    else { setQrAmount(numValue); const qr = parseInt(numValue) || 0; if (qr <= total) setCashAmount(String(total - qr)) }
  }

  // Credit + cash/QR: typing cash or QR fills credit with whatever is left
  const handlePartialChange = (field, value) => {
    const v = value.replace(/[^0-9]/g, '')
    if (field === 'credit') { setCreditPart(v); return }
    const cash = field === 'cash' ? num(v) : num(cashAmount)
    const qr = field === 'qr' ? num(v) : num(qrAmount)
    if (field === 'cash') setCashAmount(v); else setQrAmount(v)
    if (cash + qr <= total) setCreditPart(String(total - cash - qr))
  }
  const selectCreditor = (creditor) => { setSelectedCreditor(creditor); setShowCreditorList(false); setCreditorSearch('') }

  const newPhoneCheck = newCreditorPhone ? checkPhone(newCreditorPhone) : null
  const handleAddCreditor = async () => {
    if (!newCreditorName.trim()) return
    const checked = checkPhone(newCreditorPhone)
    if (checked.error) { setAddCreditorError(checked.error); return }
    setAddingCreditor(true)
    setAddCreditorError('')
    const result = await api.addCreditor(newCreditorName.trim(), checked.phone, null, user.name)
    setAddingCreditor(false)
    if (result?.success && result.creditor) {
      setCreditors(prev => [...prev, result.creditor])
      setSelectedCreditor(result.creditor)
      setShowAddCreditor(false)
      setNewCreditorName('')
      setNewCreditorPhone('')
    } else {
      setAddCreditorError(result?.message || 'Could not add creditor')
    }
  }

  const renderCreditorSelection = () => (
    <div style={styles.creditorSection}>
      {selectedCreditor && creditLimit != null && (
        <p style={{ fontSize: 13, margin: '0 0 8px', color: overLimit ? '#f87171' : '#888' }}>
          {overLimit
            ? `⛔ Over the Rs. ${creditLimit.toLocaleString()} credit limit. ${selectedCreditor.name} can take at most Rs. ${creditRoom.toLocaleString()} more on credit${creditRoom > 0 ? '; take the rest in cash or QR' : ''}.`
            : `Can take up to Rs. ${creditRoom.toLocaleString()} more on credit (limit Rs. ${creditLimit.toLocaleString()}).`}
        </p>
      )}
      <div style={styles.creditorPicker}>
        {selectedCreditor ? (
          <div style={styles.selectedCreditor}>
            <span>👤 {selectedCreditor.name}</span>
            {selectedCreditor.balance > 0 && <span style={styles.existingDebt}>(Owes: Rs. {selectedCreditor.balance.toLocaleString()})</span>}
            <button onClick={() => setSelectedCreditor(null)} style={styles.clearBtn}>✕</button>
          </div>
        ) : (
          <div style={styles.creditorSearch}>
            <input type="text" value={creditorSearch} onChange={(e) => { setCreditorSearch(capitalizeFirstLetter(e.target.value)); setShowCreditorList(true) }} onFocus={() => setShowCreditorList(true)} placeholder="Search or add creditor..." style={styles.input} />
            {showCreditorList && (
              <div style={styles.creditorDropdown}>
                <div onClick={() => { setShowAddCreditor(true); setShowCreditorList(false); setNewCreditorName(capitalizeFirstLetter(creditorSearch)) }} style={styles.addCreditorOption}>
                  <span>+ Add New Creditor</span>
                  {creditorSearch && <span style={styles.searchHint}>"{creditorSearch}"</span>}
                </div>
                {filteredCreditors.length === 0 ? (
                  <div style={styles.noCreditors}>{creditorSearch ? 'No matching creditors' : 'No creditors yet'}</div>
                ) : (
                  filteredCreditors.slice(0, 5).map(c => (
                    <div key={c.id} onClick={() => selectCreditor(c)} style={styles.creditorOption}>
                      <span>{c.name}</span>
                      {c.balance > 0 && <span style={styles.pendingBadge}>Rs. {c.balance.toLocaleString()}</span>}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <button onClick={onBack} style={styles.backButton}>← Back</button>
        <h1>{isSplit ? `Split Bill - ${table}` : `Settle - ${table}`}</h1>
      </header>
      <div style={styles.settleContainer}>
        <div style={styles.billSummary}>
          <h3>Bill Summary</h3>
          {customerName && <div style={styles.customerDisplay}>👤 {customerName}</div>}
          {groupedItems.map((group, idx) => (
            <div key={idx} style={styles.summaryItem}>
              <span>{group.name}{group.quantity > 1 && <span style={styles.quantityBadge}> x{group.quantity}</span>}</span>
              <span>Rs. {group.price * group.quantity}</span>
            </div>
          ))}
          {extraTowardTable > 0 && (
            <div style={styles.summaryItem}><span>Extra towards the table</span><span>+ Rs. {extraTowardTable}</span></div>
          )}
          {prepaidAmount > 0 && (
            <div style={styles.summaryItem}><span>Already paid by split bills</span><span style={{ color: '#4ade80' }}>− Rs. {prepaidAmount}</span></div>
          )}
          <div style={styles.summaryTotal}><span>{isSplit ? 'This bill' : 'Total'}</span><span>Rs. {total}</span></div>
        </div>
        <div style={styles.paymentSection}>
            <>
              <h3>Payment Mode</h3>
              <div style={styles.paymentGrid}>
                {PAYMENT_MODES.map(mode => (
                  <button key={mode.id} onClick={() => { setSelectedPayment(mode.id); setCashAmount(''); setQrAmount(''); setCreditPart(''); setTendered(''); setQrSeveral(false); setQrParts(['', '']); if (mode.id !== 'credit' && mode.id !== 'partial') setSelectedCreditor(null) }}
                    style={{ ...styles.paymentButton, background: selectedPayment === mode.id ? mode.color : '#3d3d3d', borderColor: selectedPayment === mode.id ? '#fff' : '#555' }}>
                    {mode.label}
                  </button>
                ))}
              </div>
              {selectedPayment === 'cash' && (
                <div style={styles.tenderBox}>
                  <div style={styles.tenderLabel}>Cash received from customer</div>
                  <div style={styles.quickRow}>
                    {quickCash.map(n => (
                      <button key={n} onClick={() => setTendered(String(n))}
                        style={{ ...styles.quickBtn, ...(tenderedNum === n && tendered !== '' ? styles.quickBtnOn : {}) }}>
                        {n === total ? 'Exact' : `Rs. ${n.toLocaleString()}`}
                      </button>
                    ))}
                  </div>
                  <input type="number" inputMode="numeric" value={tendered} onChange={e => setTendered(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="Or type the amount" style={styles.tenderInput} aria-label="Cash received" />
                  {changeDue != null && (
                    <div style={styles.changeBox}>
                      <div style={styles.changeLabel}>Give back</div>
                      <div style={styles.changeValue}>Rs. {changeDue.toLocaleString()}</div>
                    </div>
                  )}
                  {cashShort && <div style={styles.shortBox}>Rs. {(total - tenderedNum).toLocaleString()} short</div>}
                </div>
              )}
              {selectedPayment === 'qr' && (
                <div style={styles.tenderBox}>
                  <div style={styles.tenderLabel}>How was it paid?</div>
                  <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
                    <button onClick={() => setQrSeveral(false)} style={{ ...styles.qrHowBtn, ...(!qrSeveral ? styles.quickBtnOn : {}) }}>One QR payment</button>
                    <button onClick={() => setQrSeveral(true)} style={{ ...styles.qrHowBtn, ...(qrSeveral ? styles.quickBtnOn : {}) }}>Several QR payments</button>
                  </div>
                  {qrSeveral && (
                    <>
                      <p style={{ color: '#aaa', fontSize: 13, margin: '4px 0 10px' }}>Enter each QR payment as it shows in the QR app.</p>
                      {qrParts.map((v, i) => (
                        <div key={i} style={styles.qrPartRow}>
                          <label style={styles.qrPartLabel}>Payment {i + 1}</label>
                          <input type="text" inputMode="numeric" value={v} onChange={e => setQrPart(i, e.target.value)} placeholder="Rs." style={styles.qrPartInput} aria-label={`QR payment ${i + 1}`} />
                          {v === '' && qrLeft > 0 && (
                            <button onClick={() => setQrPart(i, String(qrLeft))} style={styles.qrRestBtn}>Rs. {qrLeft} (the rest)</button>
                          )}
                          {qrParts.length > 2 && (
                            <button onClick={() => setQrParts(parts => parts.filter((_, j) => j !== i))} style={styles.qrRemoveBtn} aria-label={`Remove payment ${i + 1}`}>✕</button>
                          )}
                        </div>
                      ))}
                      <button onClick={() => setQrParts(parts => [...parts, ''])} style={styles.qrAddBtn}>+ Another payment</button>
                      <div style={{ ...styles.qrSum, color: qrLeft === 0 ? '#4ade80' : '#fbbf24' }}>
                        {qrPartNums.filter(Boolean).map(n => `Rs. ${n}`).join(' + ') || 'Rs. 0'} = Rs. {qrPartsSum} of Rs. {total}
                        {qrLeft > 0 ? ` · Rs. ${qrLeft} still to enter` : qrLeft < 0 ? ` · Rs. ${-qrLeft} too much` : ' ✔'}
                      </div>
                    </>
                  )}
                </div>
              )}
              {selectedPayment === 'cash_qr' && (
                <div style={styles.splitSection}>
                  <div style={styles.splitInputs}>
                    <div style={styles.splitInput}><label>Cash:</label><input type="text" value={cashAmount} onChange={(e) => handleCashQrChange('cash', e.target.value)} placeholder="0" style={styles.input} /></div>
                    <div style={styles.splitInput}><label>QR:</label><input type="text" value={qrAmount} onChange={(e) => handleCashQrChange('qr', e.target.value)} placeholder="0" style={styles.input} /></div>
                  </div>
                  {(parseInt(cashAmount) || 0) + (parseInt(qrAmount) || 0) !== total && <p style={styles.splitWarning}>Must equal Rs. {total} (currently Rs. {(parseInt(cashAmount) || 0) + (parseInt(qrAmount) || 0)})</p>}
                </div>
              )}
              {selectedPayment === 'credit' && <div style={styles.creditInput}><label>Credit To:</label>{renderCreditorSelection()}</div>}
              {selectedPayment === 'partial' && (
                <div style={styles.splitSection}>
                  <div style={styles.splitInputs}>
                    <div style={styles.splitInput}><label>Cash:</label><input type="text" inputMode="numeric" value={cashAmount} onChange={(e) => handlePartialChange('cash', e.target.value)} placeholder="0" style={styles.input} /></div>
                    <div style={styles.splitInput}><label>QR:</label><input type="text" inputMode="numeric" value={qrAmount} onChange={(e) => handlePartialChange('qr', e.target.value)} placeholder="0" style={styles.input} /></div>
                    <div style={styles.splitInput}><label>Credit:</label><input type="text" inputMode="numeric" value={creditPart} onChange={(e) => handlePartialChange('credit', e.target.value)} placeholder="0" style={styles.input} /></div>
                  </div>
                  {partialSum !== total && <p style={styles.splitWarning}>Cash + QR + Credit must equal Rs. {total} (currently Rs. {partialSum})</p>}
                  {partialSum === total && num(creditPart) === 0 && <p style={styles.splitWarning}>Nothing on credit: use Cash, QR or Split instead</p>}
                  {partialSum === total && num(creditPart) > 0 && num(cashAmount) + num(qrAmount) === 0 && <p style={styles.splitWarning}>Nothing paid now: use Credit instead</p>}
                  <div style={styles.creditInput}><label>Credit To:</label>{renderCreditorSelection()}</div>
                  <p style={{ color: '#888', fontSize: 12, marginTop: 8 }}>The whole bill goes into the creditor's history; only the credit part is added to what they owe.</p>
                </div>
              )}
            </>
          <button onClick={handleConfirm} disabled={!canConfirm || processing} style={{ ...styles.confirmButton, opacity: canConfirm && !processing ? 1 : 0.5 }}>
            {processing ? 'Processing...' : `Confirm ${isCounter ? 'Sale' : 'Settlement'}`}
          </button>
        </div>
      </div>
      {showAddCreditor && (
        <div style={styles.modalOverlay}>
          <div style={styles.modal}>
            <h3>Add New Creditor</h3>
            <div style={styles.addCreditorForm}>
              <div style={styles.inputGroup}><label>Name *</label><input type="text" value={newCreditorName} onChange={(e) => setNewCreditorName(capitalizeFirstLetter(e.target.value))} placeholder="Customer name" style={styles.input} autoFocus /></div>
              <div style={styles.inputGroup}><label>Phone *</label><input type="tel" inputMode="tel" value={newCreditorPhone} onChange={(e) => { setNewCreditorPhone(e.target.value); setAddCreditorError('') }} placeholder="98XXXXXXXX" style={styles.input} />{newPhoneCheck?.error && <p style={{ color: '#fbbf24', fontSize: 12, margin: '4px 0 0' }}>{newPhoneCheck.error}</p>}</div>
              {addCreditorError && <p style={{ color: '#f87171', fontSize: 14 }}>{addCreditorError}</p>}
            </div>
            <div style={styles.modalButtons}>
              <button onClick={() => { setShowAddCreditor(false); setNewCreditorName(''); setNewCreditorPhone(''); setAddCreditorError('') }} style={styles.modalCancel} disabled={addingCreditor}>Cancel</button>
              <button onClick={handleAddCreditor} style={styles.modalConfirm} disabled={!newCreditorName.trim() || !newPhoneCheck || !!newPhoneCheck.error || addingCreditor}>{addingCreditor ? 'Adding...' : 'Add & Select'}</button>
            </div>
          </div>
        </div>
      )}
      {showSuccess && completedBillInfo && (
        <div style={styles.modalOverlay}>
          <div style={styles.modal}>
            <div style={styles.successIcon}>✓</div>
            <h3 style={styles.successTitle}>{isSplit ? 'Split Bill Paid!' : 'Bill Completed Successfully!'}</h3>
            <div style={styles.successDetails}>
              <p style={styles.successTable}>{completedBillInfo.table}</p>
              {completedBillInfo.customerName && <p style={styles.successCustomer}>👤 {completedBillInfo.customerName}</p>}
              <p style={styles.successTotal}>Rs. {completedBillInfo.total.toLocaleString()}</p>
              <p style={styles.successPayment}>{completedBillInfo.paymentLabel}</p>
              {completedBillInfo.changeDue != null && (
                <div style={{ ...styles.changeBox, marginTop: 12 }}>
                  <div style={styles.changeLabel}>Give back</div>
                  <div style={styles.changeValue}>Rs. {completedBillInfo.changeDue.toLocaleString()}</div>
                </div>
              )}
            </div>
            {saveError && <p style={styles.saveError}>{saveError}</p>}
            <button onClick={handleSuccessOk} disabled={saving} style={{ ...styles.successButton, opacity: saving ? 0.6 : 1, cursor: saving ? 'wait' : 'pointer' }}>{saving ? 'Saving…' : saveError ? 'Retry' : 'OK'}</button>
          </div>
        </div>
      )}
    </div>
  )
}

const styles = {
  qrHowBtn: { flex: 1, padding: '12px 10px', background: '#3d3d3d', border: '1px solid #555', borderRadius: 8, color: '#fff', cursor: 'pointer', fontSize: 15 },
  qrPartRow: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 },
  qrPartLabel: { width: 80, color: '#aaa', fontSize: 14, flexShrink: 0 },
  qrPartInput: { width: 110, padding: '10px 12px', fontSize: 18, borderRadius: 8, border: '1px solid #555', background: '#1e1e1e', color: '#fff' },
  qrRestBtn: { background: '#2d4a6d', border: '1px solid #3b5f8a', color: '#fff', borderRadius: 8, padding: '8px 10px', cursor: 'pointer', fontSize: 13 },
  qrRemoveBtn: { background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 18, marginLeft: 'auto' },
  qrAddBtn: { background: 'none', border: '1px dashed #555', color: '#93c5fd', borderRadius: 8, padding: '8px 12px', cursor: 'pointer', fontSize: 14, marginTop: 2 },
  qrSum: { marginTop: 12, fontSize: 15, fontWeight: 'bold' },
  container: { minHeight: '100vh', padding: '20px' },
  header: { textAlign: 'center', marginBottom: '30px', position: 'relative' },
  backButton: { position: 'absolute', left: 0, top: '50%', transform: 'translateY(-50%)', background: '#333', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '8px', cursor: 'pointer', fontSize: '16px' },
  settleContainer: { display: 'flex', gap: '30px', maxWidth: '900px', margin: '0 auto', flexWrap: 'wrap' },
  billSummary: { background: '#2a2a2a', borderRadius: '12px', padding: '20px', flex: '1', minWidth: '280px' },
  customerDisplay: { background: '#1e3d1e', color: '#4ade80', padding: '10px 15px', borderRadius: '8px', marginBottom: '15px', fontSize: '16px' },
  summaryItem: { display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #333', fontSize: '14px' },
  quantityBadge: { color: '#4ade80', fontWeight: 'bold' },
  summaryTotal: { display: 'flex', justifyContent: 'space-between', padding: '15px 0', marginTop: '10px', borderTop: '2px solid #444', fontSize: '20px', fontWeight: 'bold' },
  paymentSection: { background: '#2a2a2a', borderRadius: '12px', padding: '20px', flex: '1', minWidth: '280px' },
  partialToggle: { marginBottom: '20px', paddingBottom: '15px', borderBottom: '1px solid #444' },
  toggleLabel: { display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontSize: '14px' },
  checkbox: { width: '18px', height: '18px', cursor: 'pointer' },
  paymentGrid: { display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px', marginTop: '15px' },
  paymentButton: { padding: '20px 15px', border: '2px solid #555', borderRadius: '8px', color: '#fff', fontSize: '14px', fontWeight: 'bold', cursor: 'pointer', transition: 'all 0.2s' },
  splitSection: { marginTop: '20px' },
  tenderBox: { marginTop: '20px', background: '#1e1e1e', borderRadius: '12px', padding: '16px' },
  tenderLabel: { color: '#aaa', fontSize: '15px', marginBottom: '10px' },
  quickRow: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', marginBottom: '12px' },
  quickBtn: { padding: '16px 8px', fontSize: '18px', fontWeight: 'bold', borderRadius: '10px', border: '2px solid #555', background: '#333', color: '#fff', cursor: 'pointer' },
  quickBtnOn: { background: '#2d5a2d', borderColor: '#4ade80' },
  tenderInput: { width: '100%', padding: '16px', fontSize: '26px', textAlign: 'center', borderRadius: '10px', border: '2px solid #555', background: '#333', color: '#fff', boxSizing: 'border-box' },
  changeBox: { marginTop: '14px', background: '#1e3d1e', border: '2px solid #4ade80', borderRadius: '12px', padding: '14px', textAlign: 'center' },
  changeLabel: { color: '#bbf7d0', fontSize: '16px' },
  changeValue: { color: '#4ade80', fontSize: '44px', fontWeight: 'bold', lineHeight: 1.1 },
  shortBox: { marginTop: '14px', background: '#3d1e1e', border: '2px solid #f87171', borderRadius: '12px', padding: '14px', textAlign: 'center', color: '#f87171', fontSize: '22px', fontWeight: 'bold' },
  splitInputs: { display: 'flex', gap: '15px' },
  splitInput: { flex: 1 },
  splitWarning: { color: '#e74c3c', fontSize: '13px', marginTop: '10px' },
  creditInput: { marginTop: '20px' },
  input: { width: '100%', padding: '12px', marginTop: '8px', border: '1px solid #555', borderRadius: '8px', background: '#333', color: '#fff', fontSize: '16px', boxSizing: 'border-box' },
  partialSection: { marginBottom: '20px' },
  inputGroup: { marginTop: '15px' },
  methodButtons: { display: 'flex', gap: '10px', marginTop: '8px' },
  methodButton: { flex: 1, padding: '12px', border: '1px solid #555', borderRadius: '8px', color: '#fff', fontSize: '14px', cursor: 'pointer' },
  partialBreakdown: { background: '#333', borderRadius: '8px', padding: '15px', marginTop: '15px' },
  breakdownRow: { display: 'flex', justifyContent: 'space-between', padding: '5px 0' },
  paidAmount: { color: '#4ade80', fontWeight: 'bold' },
  creditAmountText: { color: '#f87171', fontWeight: 'bold' },
  confirmButton: { width: '100%', background: '#2d5a2d', color: '#fff', border: 'none', padding: '15px', borderRadius: '8px', fontSize: '16px', fontWeight: 'bold', cursor: 'pointer', marginTop: '20px' },
  creditorSection: { marginTop: '10px' },
  creditorPicker: { position: 'relative' },
  selectedCreditor: { display: 'flex', alignItems: 'center', gap: '10px', background: '#2d5a2d', padding: '12px 15px', borderRadius: '8px' },
  existingDebt: { color: '#fbbf24', fontSize: '12px' },
  clearBtn: { marginLeft: 'auto', background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer', fontSize: '16px' },
  creditorSearch: { position: 'relative' },
  creditorDropdown: { position: 'absolute', top: '100%', left: 0, right: 0, background: '#333', borderRadius: '8px', marginTop: '4px', maxHeight: '250px', overflow: 'auto', zIndex: 10, border: '1px solid #555' },
  addCreditorOption: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 15px', cursor: 'pointer', background: '#2d4a3e', borderBottom: '1px solid #444', color: '#4ade80', fontWeight: 'bold' },
  searchHint: { color: '#888', fontSize: '12px', fontWeight: 'normal' },
  noCreditors: { padding: '15px', color: '#888', textAlign: 'center', fontSize: '13px' },
  creditorOption: { display: 'flex', justifyContent: 'space-between', padding: '12px 15px', cursor: 'pointer', borderBottom: '1px solid #444' },
  pendingBadge: { color: '#f87171', fontSize: '12px' },
  addCreditorForm: { marginTop: '15px' },
  modalOverlay: { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 },
  modal: { background: '#2a2a2a', padding: '30px', borderRadius: '12px', minWidth: '320px', textAlign: 'center' },
  modalButtons: { display: 'flex', gap: '10px', marginTop: '20px' },
  modalCancel: { flex: 1, padding: '12px', background: '#444', color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer' },
  modalConfirm: { flex: 1, padding: '12px', background: '#2d5a2d', color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' },
  successIcon: { width: '70px', height: '70px', borderRadius: '50%', background: '#1e3d1e', color: '#4ade80', fontSize: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px', border: '3px solid #2d5a2d' },
  successTitle: { color: '#4ade80', marginBottom: '15px', fontSize: '20px' },
  successDetails: { background: '#333', borderRadius: '8px', padding: '15px', marginBottom: '20px' },
  successTable: { fontSize: '18px', fontWeight: 'bold', margin: '0 0 5px 0' },
  successCustomer: { color: '#888', margin: '5px 0', fontSize: '14px' },
  successTotal: { fontSize: '24px', fontWeight: 'bold', color: '#4ade80', margin: '10px 0 5px 0' },
  successPayment: { color: '#888', margin: '0', fontSize: '14px' },
  saveError: { color: '#f87171', fontSize: '14px', marginBottom: '10px', textAlign: 'center' },
  successButton: { width: '100%', padding: '15px', background: '#2d5a2d', color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold' },
}

export default SettleView