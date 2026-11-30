//Setting up the unit tests
import APIPlaid from './plaidApi';
import plaidClient from '../models/client';

jest.mock('../models/client', () => ({
    __esModule: true,
    default: {
        linkTokenCreate: jest.fn(),
        itemPublicTokenExchange: jest.fn(),
        accountsGet: jest.fn(),
        transactionsGet: jest.fn(),
        transactionsRefresh: jest.fn()
    }
}));

const mockedPlaidClient = jest.mocked(plaidClient);
const apiPlaid = new APIPlaid();

// link_token_create
describe('link_token_create', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('should create and return a link token', async () => {
        mockedPlaidClient.linkTokenCreate.mockResolvedValue({
            data: {
                link_token: 'test-link-token'
            }
        } as Awaited<ReturnType<typeof plaidClient.linkTokenCreate>>);

        const result = await apiPlaid.link_token_create('user-123');

        expect(result).toBe('test-link-token');

        expect(mockedPlaidClient.linkTokenCreate).toHaveBeenCalledWith({
            user: {
                client_user_id: 'user-123'
            },
            client_name: 'Personal Finance App',
            products: ['transactions'],
            country_codes: ['US'],
            language: 'en'
        });
    });

    it('should throw an error if Plaid fails', async () => {
        const error = new Error('Plaid API error');

        mockedPlaidClient.linkTokenCreate.mockRejectedValue(error);

        await expect(
            apiPlaid.link_token_create('user-123')
        ).rejects.toThrow('Plaid API error');
    });
});


// public_token_exchange
describe('public_token_exchange', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('should exchange a public token and return credentials', async () => {
        mockedPlaidClient.itemPublicTokenExchange.mockResolvedValue({
            data: {
                access_token: 'test-access-token',
                item_id: 'test-item-id'
            }
        } as Awaited<ReturnType<typeof plaidClient.itemPublicTokenExchange>>);

        const result = await apiPlaid.public_token_exchange('test-public-token');

        expect(result).toEqual({
            accessToken: 'test-access-token',
            itemId: 'test-item-id'
        });

        expect(mockedPlaidClient.itemPublicTokenExchange).toHaveBeenCalledWith({
            public_token: 'test-public-token'
        });
    });

    it('should throw an error if token exchange fails', async () => {
        mockedPlaidClient.itemPublicTokenExchange.mockRejectedValue(
            new Error('Token exchange failed')
        );

        await expect(
            apiPlaid.public_token_exchange('invalid-token')
        ).rejects.toThrow('Token exchange failed');
    });
});

// accounts_get
describe('accounts_get', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('should return the users bank accounts', async () => {
        const accounts = [
            { account_id: 'account-1', name: 'Checking' },
            { account_id: 'account-2', name: 'Savings' }
        ];

        mockedPlaidClient.accountsGet.mockResolvedValue({
            data: {
                accounts
            }
        } as Awaited<ReturnType<typeof plaidClient.accountsGet>>);

        const result = await apiPlaid.accounts_get('test-access-token');

        expect(result).toEqual(accounts);

        expect(mockedPlaidClient.accountsGet).toHaveBeenCalledWith({
            access_token: 'test-access-token'
        });
    });

    it('should throw an error if retrieving accounts fails', async () => {
        mockedPlaidClient.accountsGet.mockRejectedValue(
            new Error('Unable to retrieve accounts')
        );

        await expect(
            apiPlaid.accounts_get('test-access-token')
        ).rejects.toThrow('Unable to retrieve accounts');
    });
});

// transactions_get
describe('transactions_get', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('should return transactions when there is only one page', async () => {
        const transactions = [
            { transaction_id: 'transaction-1' },
            { transaction_id: 'transaction-2' }
        ];

        mockedPlaidClient.transactionsGet.mockResolvedValue({
            data: {
                transactions,
                total_transactions: 2
            }
        } as Awaited<ReturnType<typeof plaidClient.transactionsGet>>);

        const result = await apiPlaid.transactions_get(
            'test-access-token',
            '2026-01-01',
            '2026-01-31'
        );

        expect(result).toEqual(transactions);

        expect(mockedPlaidClient.transactionsGet).toHaveBeenCalledTimes(1);
    });

    it('should retrieve additional pages of transactions', async () => {
        const firstPage = [
            { transaction_id: 'transaction-1' },
            { transaction_id: 'transaction-2' }
        ];

        const secondPage = [
            { transaction_id: 'transaction-3' }
        ];

        mockedPlaidClient.transactionsGet
            .mockResolvedValueOnce({
                data: {
                    transactions: firstPage,
                    total_transactions: 3
                }
            } as Awaited<ReturnType<typeof plaidClient.transactionsGet>>)
            .mockResolvedValueOnce({
                data: {
                    transactions: secondPage,
                    total_transactions: 3
                }
            } as Awaited<ReturnType<typeof plaidClient.transactionsGet>>);

        const result = await apiPlaid.transactions_get(
            'test-access-token',
            '2026-01-01',
            '2026-01-31'
        );

        expect(result).toHaveLength(3);

        expect(result.map(transaction => transaction.transaction_id)).toEqual([
            'transaction-1',
            'transaction-2',
            'transaction-3'
        ]);

        expect(mockedPlaidClient.transactionsGet).toHaveBeenCalledTimes(2);

        expect(mockedPlaidClient.transactionsGet).toHaveBeenNthCalledWith(
            2,
            expect.objectContaining({
                access_token: 'test-access-token',
                options: {
                    count: 500,
                    offset: 2
                }
            })
        );
    });

    it('should throw an error if retrieving transactions fails', async () => {
        mockedPlaidClient.transactionsGet.mockRejectedValue(
            new Error('Transaction retrieval failed')
        );

        await expect(
            apiPlaid.transactions_get(
                'test-access-token',
                '2026-01-01',
                '2026-01-31'
            )
        ).rejects.toThrow('Transaction retrieval failed');
    });
});

// transactions_refresh
describe('transactions_refresh', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('should request a transaction refresh', async () => {
        mockedPlaidClient.transactionsRefresh.mockResolvedValue(
            {} as Awaited<ReturnType<typeof plaidClient.transactionsRefresh>>
        );

        await expect(
            apiPlaid.transactions_refresh('test-access-token')
        ).resolves.toBeUndefined();

        expect(mockedPlaidClient.transactionsRefresh).toHaveBeenCalledWith({
            access_token: 'test-access-token'
        });
    });

    it('should throw an error if refreshing transactions fails', async () => {
        mockedPlaidClient.transactionsRefresh.mockRejectedValue(
            new Error('Transaction refresh failed')
        );

        await expect(
            apiPlaid.transactions_refresh('test-access-token')
        ).rejects.toThrow('Transaction refresh failed');
    });
});
