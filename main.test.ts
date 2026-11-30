// Setting up unit tests
import Main from './main';
import APIPlaid from './services/plaidApi';
import { Server, request } from 'node:http';

// Define the expected portfolio response structure
// Had to define it cause it got mad at any and unknown
type PortfolioResponse = {
    accounts: {
        account_id: string;
        name: string;
        mask: string | null;
    }[];
    transactions: {
        transaction_id: string;
        account_id: string;
        name: string;
        merchant_name: string | null;
        amount: number;
        iso_currency_code: string | null;
        date: string;
        pending: boolean;
        personal_finance_category: {
            primary: string;
            detailed: string;
        } | null;
    }[];
    demo: boolean;
    updatedAt: string;
};

describe('Main', () => {

    let server: Server;
    let baseUrl: string;

    const mockPlaid = {
        link_token_create: jest.fn(),
        public_token_exchange: jest.fn(),
        accounts_get: jest.fn(),
        transactions_get: jest.fn(),
        transactions_refresh: jest.fn()
    };

    beforeEach(async () => {
        // Reset mock functions before each test
        jest.resetAllMocks();
        process.env.PLAID_ENV = 'sandbox';
        const main = new Main(mockPlaid as unknown as APIPlaid);

        // Start server using an available port
        server = await main.startServer(0);
        const address = server.address();

        if (!address || typeof address === 'string') {
            throw new Error('Server failed to start');
        }

        baseUrl = `http://localhost:${address.port}`;
    });

    afterEach(async () => {
        // Close server after each test
        await new Promise<void>((resolve, reject) => {
            server.close(error => {
                if (error) reject(error);
                else resolve();
            });
        });
    });

    // Helper function to send POST requests
    async function post(
        url: string,
        body: object
    ): Promise<{
        status: number;
        json: () => Promise<Record<string, unknown>>;
    }> {

        return new Promise((resolve, reject) => {

            const requestBody = JSON.stringify(body);

            const req = request(
                `${baseUrl}${url}`,
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Content-Length': Buffer.byteLength(requestBody)
                    }
                },
                (res) => {

                    let data = '';

                    res.on('data', chunk => {
                        data += chunk.toString();
                    });

                    res.on('end', () => {
                        try {
                            resolve({
                                status: res.statusCode || 500,
                                json: async () =>
                                    JSON.parse(data) as Record<string, unknown>
                            });
                        } catch (error) {
                            reject(error);
                        }
                    });
                }
            );

            req.on('error', reject);
            req.write(requestBody);
            req.end();
        });
    }

    // Link Token Tests
    describe('POST /api/plaid/link-token', () => {

        it('should create a link token', async () => {

            mockPlaid.link_token_create.mockResolvedValue('test-token');

            const response = await post('/api/plaid/link-token', {
                userId: 'user123'
            });

            expect(response.status).toBe(200);

            expect(await response.json()).toEqual({
                linkToken: 'test-token'
            });

            expect(mockPlaid.link_token_create)
                .toHaveBeenCalledWith('user123');
        });

        it('should return 400 if userId is missing', async () => {
            const response = await post('/api/plaid/link-token', {});
            expect(response.status).toBe(400);
            expect(await response.json()).toEqual({
                error: 'Missing userId'
            });
            expect(mockPlaid.link_token_create).not.toHaveBeenCalled();
        });

        it('should return 500 if Plaid fails to create a link token', async () => {
            mockPlaid.link_token_create.mockRejectedValue(
                new Error('Plaid API error')
            );

            const response = await post('/api/plaid/link-token', {
                userId: 'user123'
            });

            expect(response.status).toBe(500);
            expect(await response.json()).toEqual({
                error: 'Internal server error'
            });
        });
    });

    // Exchange Token Tests
    describe('POST /api/plaid/exchange-token', () => {
        it('should exchange a public token', async () => {
            mockPlaid.public_token_exchange.mockResolvedValue({
                accessToken: 'access-token',
                itemId: 'item-id'
            });

            const response = await post('/api/plaid/exchange-token', {
                userId: 'user123',
                publicToken: 'public-token'
            });

            expect(response.status).toBe(200);

            expect(await response.json()).toEqual({
                success: true
            });

            expect(mockPlaid.public_token_exchange)
                .toHaveBeenCalledWith('public-token');
        });

        it('should return 400 if userId or publicToken is missing', async () => {
            const response = await post('/api/plaid/exchange-token', {
                userId: 'user123'
            });

            expect(response.status).toBe(400);

            expect(await response.json()).toEqual({
                error: 'Missing userId or publicToken'
            });

            expect(mockPlaid.public_token_exchange).not.toHaveBeenCalled();
        });

        it('should return 500 if Plaid fails to exchange the token', async () => {
            mockPlaid.public_token_exchange.mockRejectedValue(
                new Error('Plaid API error')
            );

            const response = await post('/api/plaid/exchange-token', {
                userId: 'user123',
                publicToken: 'public-token'
            });

            expect(response.status).toBe(500);

            expect(await response.json()).toEqual({
                error: 'Internal server error'
            });
        });
    });

    // Portfolio History Tests
    describe('POST /api/portfolio/history', () => {
        it('should return 400 if required information is missing', async () => {

            const response = await post('/api/portfolio/history', {
                userId: 'user123'
            });

            expect(response.status).toBe(400);

            expect(await response.json()).toEqual({
                error: 'Missing required information'
            });
        });

        it('should return 404 if the user has no linked account', async () => {
            const response = await post('/api/portfolio/history', {
                userId: 'user123',
                startDate: '2026-01-01',
                endDate: '2026-01-31'
            });

            expect(response.status).toBe(404);

            expect(await response.json()).toEqual({
                error: 'No linked Plaid account found'
            });
        });

        it('should return account and transaction information', async () => {
            // Link the user first
            mockPlaid.public_token_exchange.mockResolvedValue({
                accessToken: 'access-token',
                itemId: 'item-id'
            });

            await post('/api/plaid/exchange-token', {
                userId: 'user123',
                publicToken: 'public-token'
            });

            // Mock account information
            mockPlaid.accounts_get.mockResolvedValue([
                {
                    account_id: 'account123',
                    name: 'Checking',
                    mask: '1234'
                }
            ]);

            // Mock transaction information
            mockPlaid.transactions_get.mockResolvedValue([
                {
                    transaction_id: 'transaction123',
                    account_id: 'account123',
                    name: 'Coffee Shop',
                    merchant_name: 'Coffee Shop',
                    amount: 5.50,
                    iso_currency_code: 'USD',
                    date: '2026-01-15',
                    pending: false,
                    personal_finance_category: {
                        primary: 'FOOD_AND_DRINK',
                        detailed: 'FOOD_AND_DRINK_COFFEE'
                    }
                },
                {
                    transaction_id: 'transaction456',
                    account_id: 'account123',
                    name: 'Other Purchase',
                    merchant_name: null,
                    amount: 12.00,
                    iso_currency_code: 'USD',
                    date: '2026-01-16',
                    pending: true,
                    personal_finance_category: null
                }
            ]);

            const response = await post('/api/portfolio/history', {
                userId: 'user123',
                startDate: '2026-01-01',
                endDate: '2026-01-31'
            });

            // Tell TypeScript what response structure to expect
            const data = await response.json() as unknown as PortfolioResponse;

            expect(response.status).toBe(200);

            // Check accounts
            expect(data.accounts).toHaveLength(1);
            expect(data.accounts[0].name).toBe('Checking');
            expect(data.accounts[0].mask).toBe('1234');

            // Check transactions
            expect(data.transactions).toHaveLength(2);
            expect(data.transactions[0].name).toBe('Coffee Shop');
            expect(data.transactions[0].personal_finance_category).toEqual({
                primary: 'FOOD_AND_DRINK',
                detailed: 'FOOD_AND_DRINK_COFFEE'
            });

            // Check transaction without a category
            expect(data.transactions[1].personal_finance_category).toBeNull();

            // Check additional response information
            expect(data.demo).toBe(true);
            expect(data.updatedAt).toBeDefined();

            // Verify Plaid methods were called correctly
            expect(mockPlaid.accounts_get)
                .toHaveBeenCalledWith('access-token');

            expect(mockPlaid.transactions_get)
                .toHaveBeenCalledWith(
                    'access-token',
                    '2026-01-01',
                    '2026-01-31'
                );
        });

        it('should return 500 if Plaid fails to retrieve accounts', async () => {

            // Link the user first
            mockPlaid.public_token_exchange.mockResolvedValue({
                accessToken: 'access-token',
                itemId: 'item-id'
            });

            await post('/api/plaid/exchange-token', {
                userId: 'user123',
                publicToken: 'public-token'
            });

            mockPlaid.accounts_get.mockRejectedValue(
                new Error('Plaid API error')
            );

            const response = await post('/api/portfolio/history', {
                userId: 'user123',
                startDate: '2026-01-01',
                endDate: '2026-01-31'
            });

            expect(response.status).toBe(500);

            expect(await response.json()).toEqual({
                error: 'Internal server error'
            });
        });
    });

    // Refresh Tests
    describe('POST /api/plaid/refresh', () => {

        it('should return 400 if userId is missing', async () => {

            const response = await post('/api/plaid/refresh', {});

            expect(response.status).toBe(400);

            expect(await response.json()).toEqual({
                error: 'Missing userId'
            });
        });

        it('should return 404 if the user has no linked account', async () => {

            const response = await post('/api/plaid/refresh', {
                userId: 'user123'
            });

            expect(response.status).toBe(404);

            expect(await response.json()).toEqual({
                error: 'No linked Plaid account found'
            });
        });

        it('should refresh transactions successfully', async () => {

            // Link the user first
            mockPlaid.public_token_exchange.mockResolvedValue({
                accessToken: 'access-token',
                itemId: 'item-id'
            });

            await post('/api/plaid/exchange-token', {
                userId: 'user123',
                publicToken: 'public-token'
            });

            mockPlaid.transactions_refresh.mockResolvedValue(undefined);

            const response = await post('/api/plaid/refresh', {
                userId: 'user123'
            });

            expect(response.status).toBe(200);

            expect(await response.json()).toEqual({
                success: true
            });

            expect(mockPlaid.transactions_refresh)
                .toHaveBeenCalledWith('access-token');
        });

        it('should return 500 if Plaid fails to refresh transactions', async () => {

            // Link the user first
            mockPlaid.public_token_exchange.mockResolvedValue({
                accessToken: 'access-token',
                itemId: 'item-id'
            });

            await post('/api/plaid/exchange-token', {
                userId: 'user123',
                publicToken: 'public-token'
            });

            mockPlaid.transactions_refresh.mockRejectedValue(
                new Error('Plaid API error')
            );

            const response = await post('/api/plaid/refresh', {
                userId: 'user123'
            });

            expect(response.status).toBe(500);

            expect(await response.json()).toEqual({
                error: 'Internal server error'
            });
        });
    });

    // Unknown Endpoint Tests
    describe('Unknown Endpoint', () => {

        it('should return 404 for an unknown endpoint', async () => {

            const response = await post('/api/unknown', {});

            expect(response.status).toBe(404);

            expect(await response.json()).toEqual({
                error: 'Endpoint not found'
            });
        });
    });

});
