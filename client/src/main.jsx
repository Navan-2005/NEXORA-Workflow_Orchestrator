import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './app/stores/AuthContext.jsx';
import { FeedbackProvider } from './app/components/ui/Feedback.jsx';
import './main.css';

createRoot(document.getElementById('root')).render(
	<React.StrictMode>
		<BrowserRouter>
			<AuthProvider>
				<FeedbackProvider>
					<App />
				</FeedbackProvider>
			</AuthProvider>
		</BrowserRouter>
	</React.StrictMode>,
);
